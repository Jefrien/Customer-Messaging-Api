import { createHash } from 'node:crypto';
import { Prisma } from '../../generated/prisma/client.ts';
import type { PrismaClient } from '../../generated/prisma/client.ts';
import type { HandleConversationEvent } from './conversation-event.ts';

export function createMessageRepository(db: PrismaClient): HandleConversationEvent {
  return async (event) => {
    try {
      switch (event.kind) {
        case 'message': {
          const { id: wamid, timestamp: sentAt, ...data } = event.message;
          await db.whatsAppMessage.create({ data: { ...data, wamid, sentAt } });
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
