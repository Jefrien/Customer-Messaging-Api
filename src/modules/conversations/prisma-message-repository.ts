import { createHash } from 'node:crypto';
import { Prisma } from '../../generated/prisma/client.ts';
import type { PrismaClient } from '../../generated/prisma/client.ts';
import { readAgentControl, recordOperatorTakeover } from '../agent/conversation-agent-control.ts';
import { conversationKey, lockConversation, resolveConversationIdentity } from './conversation-scope.ts';
import { customerRequestedMarketingOptOut } from '../campaigns/campaign-opt-out.ts';
import { recordCampaignDeliveryStatus, recordCampaignReply } from '../campaigns/campaign-attribution.ts';
import type { HandleConversationEvent } from './conversation-event.ts';

interface MessageQueueOptions {
  agentEnabled?: boolean;
  agentMessageDebounceMs?: number;
  notificationsEnabled?: boolean;
  notify?: () => void;
}

export function createMessageRepository(db: PrismaClient, queues?: MessageQueueOptions): HandleConversationEvent {
  return async (event) => {
    try {
      switch (event.kind) {
        case 'message': {
          const { id: wamid, timestamp: sentAt, profileName, ...data } = event.message;
          const identity = resolveConversationIdentity(data);
          if (identity) {
            const incoming = data.origin === 'CUSTOMER';
            const queued = await db.$transaction(async (tx) => {
              const threadKey = await lockConversation(tx, identity);
              if (profileName) {
                await tx.whatsAppContact.upsert({
                  where: { threadKey },
                  create: {
                    threadKey,
                    accountId: identity.accountId,
                    phoneNumberId: identity.phoneNumberId,
                    peerPhone: data.peerPhone,
                    peerUserId: data.peerUserId,
                    metaName: profileName,
                  },
                  update: { metaName: profileName },
                });
              }
              const control = incoming ? await readAgentControl(tx, threadKey) : null;
              if (incoming && customerRequestedMarketingOptOut(data.payload)) {
                await tx.whatsAppMarketingConsent.updateMany({
                  where: { threadKey, optedIn: true },
                  data: { optedIn: false, source: 'Solicitud de baja recibida por WhatsApp', updatedBy: 'SYSTEM' },
                });
              }
              const queueAgent = Boolean(queues?.agentEnabled && incoming && !control?.pausedAt && !control?.permanentlyDisabledAt);
              const queuePush = Boolean(queues?.notificationsEnabled && incoming);
              const { receivedAt } = await tx.whatsAppMessage.create({
                data: {
                  ...data,
                  wamid,
                  sentAt,
                  agentJob: queueAgent ? { create: { threadKey } } : undefined,
                  pushNotificationJob: queuePush ? { create: {} } : undefined,
                },
                select: { receivedAt: true },
              });
              if (incoming) await recordCampaignReply(tx, threadKey, wamid, receivedAt);
              if (queueAgent) {
                const debounceMicroseconds = Math.max(0, queues?.agentMessageDebounceMs ?? 10_000) * 1_000;
                await tx.$executeRaw`
                  UPDATE AgentJob
                  SET availableAt = DATE_ADD(CURRENT_TIMESTAMP(3), INTERVAL ${debounceMicroseconds} MICROSECOND)
                  WHERE threadKey = ${threadKey} AND finishedAt IS NULL AND leaseToken IS NULL
                `;
              }
              if (!incoming) {
                await recordOperatorTakeover(tx, threadKey, sentAt, receivedAt);
              }
              return queueAgent || queuePush;
            });
            if (queued) {
              queues?.notify?.();
            }
          } else {
            await db.whatsAppMessage.create({ data: { ...data, wamid, sentAt } });
          }
          break;
        }
        case 'status': {
          const { kind, id: wamid, timestamp: occurredAt, ...data } = event;
          const eventKey = createHash('sha256')
            .update(JSON.stringify([data.accountId, data.phoneNumberId, wamid, data.status, occurredAt]))
            .digest('hex');
          await db.whatsAppMessageStatus.create({ data: { ...data, wamid, occurredAt, eventKey } });
          await recordCampaignDeliveryStatus(db, { wamid, status: data.status, occurredAt });
          break;
        }
        case 'change': {
          const { kind, change, id: wamid, originalId: originalWamid, timestamp: occurredAt, ...data } = event;
          await db.whatsAppMessageChange.create({ data: { ...data, kind: change, wamid, originalWamid, occurredAt } });
          break;
        }
        case 'event':
          break;
      }
    } catch (error) {
      // Each table has one deduplication key besides its generated primary key.
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') {
        throw error;
      }
    }
  };
}
