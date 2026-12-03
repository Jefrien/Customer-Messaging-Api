import { createHash } from 'node:crypto';
import { Prisma } from '../../generated/prisma/client.ts';
import type { PrismaClient } from '../../generated/prisma/client.ts';
import { readAgentControl, recordOperatorTakeover } from '../agent/conversation-agent-control.ts';
import { conversationKey, lockConversation, resolveConversationIdentity } from './conversation-scope.ts';
import type { HandleConversationEvent } from './conversation-event.ts';

interface AgentQueueOptions {
  notify?: () => void;
}

export function createMessageRepository(db: PrismaClient, agentQueue?: AgentQueueOptions): HandleConversationEvent {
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
              const queueMessage = Boolean(agentQueue && incoming && !control?.pausedAt);
              const { receivedAt } = await tx.whatsAppMessage.create({
                data: { ...data, wamid, sentAt, agentJob: queueMessage ? { create: { threadKey } } : undefined },
                select: { receivedAt: true },
              });
              if (!incoming) {
                await recordOperatorTakeover(tx, threadKey, sentAt, receivedAt);
              }
              return queueMessage;
            });
            if (queued) {
              agentQueue?.notify?.();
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
