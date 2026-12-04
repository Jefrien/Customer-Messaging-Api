import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '../src/generated/prisma/client.ts';
import { conversationKey } from '../src/modules/conversations/conversation-scope.ts';
import type { ConversationIdentity } from '../src/modules/conversations/conversation-reader.ts';

export function newTestIdentity(): ConversationIdentity {
  return {
    accountId: `test-${randomUUID()}`,
    phoneNumberId: `phone-${randomUUID()}`,
    peer: { kind: 'phone', value: '50255550000' },
  };
}

export async function cleanTestIdentity(db: PrismaClient, identity: ConversationIdentity) {
  const threadKey = conversationKey(identity);
  const where = { accountId: identity.accountId, phoneNumberId: identity.phoneNumberId };
  await db.customerOrder.deleteMany({ where });
  await db.whatsAppMessageStatus.deleteMany({ where });
  await db.whatsAppMessageChange.deleteMany({ where });
  await db.conversationActivity.deleteMany({ where: { threadKey } });
  await db.conversationPipelineEntry.deleteMany({ where: { threadKey } });
  await db.whatsAppContact.deleteMany({ where: { threadKey } });
  await db.agentThread.deleteMany({ where: { threadKey } });
  await db.whatsAppMessage.deleteMany({ where });
}
