import { Prisma } from '../../generated/prisma/client.ts';
import type { PrismaClient } from '../../generated/prisma/client.ts';
import { conversationFilter, conversationKey, resolveConversationIdentity } from './conversation-scope.ts';
import type { ConversationMessageWithStatus, ConversationReader } from './conversation-reader.ts';

const messageFields = {
  rowId: true,
  wamid: true,
  origin: true,
  type: true,
  sentAt: true,
  receivedAt: true,
  payload: true,
} satisfies Prisma.WhatsAppMessageSelect;

export function createConversationReader(db: PrismaClient): ConversationReader {
  return {
    async latestRowId() {
      const result = await db.whatsAppMessage.aggregate({ _max: { rowId: true } });
      return result._max.rowId ?? 0n;
    },

    async readStates(identities) {
      if (identities.length === 0) return new Map();
      const rows = await db.conversationReadState.findMany({
        where: { threadKey: { in: identities.map(conversationKey) } },
        select: { threadKey: true, readThroughRowId: true },
      });
      return new Map(rows.map(({ threadKey, readThroughRowId }) => [threadKey, readThroughRowId]));
    },

    async markRead(identity, wamid) {
      const message = await db.whatsAppMessage.findFirst({
        where: { ...conversationFilter(identity), origin: 'CUSTOMER', wamid },
        select: { rowId: true },
      });
      if (!message) return false;
      const threadKey = conversationKey(identity);
      await db.$executeRaw`
        INSERT INTO ConversationReadState (threadKey, readThroughRowId, updatedAt)
        VALUES (${threadKey}, ${message.rowId}, CURRENT_TIMESTAMP(3))
        ON DUPLICATE KEY UPDATE
          readThroughRowId = GREATEST(readThroughRowId, VALUES(readThroughRowId)),
          updatedAt = CURRENT_TIMESTAMP(3)
      `;
      return true;
    },

    async list({ snapshot, before, limit }) {
      const beforeClause = before === undefined ? Prisma.empty : Prisma.sql`HAVING MAX(rowId) < ${before}`;
      const latest = await db.$queryRaw<{ rowId: bigint; latestIncomingRowId: bigint | null }[]>`
        SELECT MAX(rowId) AS rowId,
               MAX(CASE WHEN origin = 'CUSTOMER' THEN rowId ELSE NULL END) AS latestIncomingRowId
        FROM WhatsAppMessage
        WHERE rowId <= ${snapshot} AND (peerUserId IS NOT NULL OR peerPhone IS NOT NULL)
        GROUP BY accountId, phoneNumberId, peerUserId, CASE WHEN peerUserId IS NULL THEN peerPhone END
        ${beforeClause}
        ORDER BY rowId DESC
        LIMIT ${limit}
      `;
      const incomingRows = new Map(latest.map(({ rowId, latestIncomingRowId }) => [rowId, latestIncomingRowId]));
      const rows = await db.whatsAppMessage.findMany({
        where: { rowId: { in: latest.map(({ rowId }) => rowId) } },
        orderBy: { rowId: 'desc' },
        select: { ...messageFields, accountId: true, phoneNumberId: true, peerUserId: true, peerPhone: true },
      });

      return rows.flatMap(({ accountId, phoneNumberId, peerUserId, peerPhone, ...latestMessage }) => {
        const identity = resolveConversationIdentity({ accountId, phoneNumberId, peerUserId, peerPhone });
        return identity ? [{ identity, peerPhone, peerUserId, latestIncomingRowId: incomingRows.get(latestMessage.rowId) ?? null, latestMessage }] : [];
      });
    },

    async exists(identity) {
      const message = await db.whatsAppMessage.findFirst({
        where: conversationFilter(identity),
        select: { rowId: true },
      });
      return message !== null;
    },

    async hasIncomingMessage(identity, wamid) {
      const message = await db.whatsAppMessage.findFirst({
        where: { ...conversationFilter(identity), origin: 'CUSTOMER', wamid },
        select: { rowId: true },
      });
      return message !== null;
    },

    recipientDetails(identity) {
      return db.whatsAppMessage.findFirst({
        where: conversationFilter(identity),
        orderBy: { rowId: 'desc' },
        select: { peerPhone: true, peerParentUserId: true },
      });
    },

    async messages(identity, before, limit) {
      const messages = await db.whatsAppMessage.findMany({
        where: {
          ...conversationFilter(identity),
          rowId: before === undefined ? undefined : { lt: before },
        },
        orderBy: { rowId: 'desc' },
        take: limit,
        select: messageFields,
      });

      const outgoingIds = messages.filter(({ origin }) => origin !== 'CUSTOMER').map(({ wamid }) => wamid);
      const statuses = outgoingIds.length === 0 ? [] : await db.$queryRaw<{
        wamid: string;
        status: string;
        occurredAt: Date | null;
      }[]>`
        SELECT ranked.wamid, ranked.status, ranked.occurredAt
        FROM (
          SELECT wamid, status, occurredAt,
                 ROW_NUMBER() OVER (
                   PARTITION BY wamid
                   ORDER BY occurredAt DESC,
                            CASE status
                              WHEN 'read' THEN 4
                              WHEN 'delivered' THEN 3
                              WHEN 'failed' THEN 2
                              WHEN 'sent' THEN 1
                              ELSE 0
                            END DESC,
                            rowId DESC
                 ) AS position
          FROM WhatsAppMessageStatus
          WHERE accountId = ${identity.accountId}
            AND phoneNumberId = ${identity.phoneNumberId}
            AND wamid IN (${Prisma.join(outgoingIds)})
        ) AS ranked
        WHERE ranked.position = 1
      `;

      const byWamid = new Map(statuses.map(({ wamid, ...status }) => [wamid, status]));
      return messages.map((message): ConversationMessageWithStatus => ({
        ...message,
        deliveryStatus: byWamid.get(message.wamid) ?? null,
      }));
    },

    mediaMessage(identity, wamid) {
      return db.whatsAppMessage.findFirst({
        where: { ...conversationFilter(identity), wamid },
        select: { type: true, payload: true },
      });
    },
  };
}
