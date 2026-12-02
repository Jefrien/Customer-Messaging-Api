import { Prisma } from '../../generated/prisma/client.ts';
import type { PrismaClient } from '../../generated/prisma/client.ts';
import type { ConversationIdentity, ConversationMessageWithStatus, ConversationReader } from './conversation-reader.ts';

const messageFields = {
  rowId: true,
  wamid: true,
  origin: true,
  type: true,
  sentAt: true,
  receivedAt: true,
  payload: true,
} satisfies Prisma.WhatsAppMessageSelect;

function conversationFilter({ accountId, phoneNumberId, peer }: ConversationIdentity) {
  return {
    accountId,
    phoneNumberId,
    ...(peer.kind === 'bsuid' ? { peerUserId: peer.value } : { peerUserId: null, peerPhone: peer.value }),
  };
}

export function createConversationReader(db: PrismaClient): ConversationReader {
  return {
    async latestRowId() {
      const result = await db.whatsAppMessage.aggregate({ _max: { rowId: true } });
      return result._max.rowId ?? 0n;
    },

    async list({ snapshot, before, limit }) {
      const beforeClause = before === undefined ? Prisma.empty : Prisma.sql`HAVING MAX(rowId) < ${before}`;
      const latest = await db.$queryRaw<{ rowId: bigint }[]>`
        SELECT MAX(rowId) AS rowId
        FROM WhatsAppMessage
        WHERE rowId <= ${snapshot} AND (peerUserId IS NOT NULL OR peerPhone IS NOT NULL)
        GROUP BY accountId, phoneNumberId, peerUserId, CASE WHEN peerUserId IS NULL THEN peerPhone END
        ${beforeClause}
        ORDER BY rowId DESC
        LIMIT ${limit}
      `;
      const rows = await db.whatsAppMessage.findMany({
        where: { rowId: { in: latest.map(({ rowId }) => rowId) } },
        orderBy: { rowId: 'desc' },
        select: { ...messageFields, accountId: true, phoneNumberId: true, peerUserId: true, peerPhone: true },
      });

      return rows.flatMap(({ accountId, phoneNumberId, peerUserId, peerPhone, ...latestMessage }) => {
        const peer = peerUserId !== null
          ? { kind: 'bsuid' as const, value: peerUserId }
          : peerPhone !== null ? { kind: 'phone' as const, value: peerPhone } : undefined;
        return peer ? [{ identity: { accountId, phoneNumberId, peer }, peerPhone, peerUserId, latestMessage }] : [];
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
  };
}
