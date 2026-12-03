import type { PrismaClient } from '../../generated/prisma/client.ts';
import type { ContactDirectory, ConversationIdentity } from './conversation-reader.ts';
import { conversationKey } from './conversation-scope.ts';

export function createPrismaContactDirectory(db: PrismaClient): ContactDirectory {
  return {
    async getMany(identities) {
      const contacts = await db.whatsAppContact.findMany({
        where: { threadKey: { in: identities.map(conversationKey) } },
        select: { threadKey: true, metaName: true, customName: true },
      });
      return new Map(contacts.map(({ threadKey, metaName, customName }) => [threadKey, { metaName, customName }]));
    },

    async setCustomName(identity: ConversationIdentity, name: string | null) {
      const threadKey = conversationKey(identity);
      const contact = await db.whatsAppContact.upsert({
        where: { threadKey },
        create: {
          threadKey,
          accountId: identity.accountId,
          phoneNumberId: identity.phoneNumberId,
          peerPhone: identity.peer.kind === 'phone' ? identity.peer.value : null,
          peerUserId: identity.peer.kind === 'bsuid' ? identity.peer.value : null,
          customName: name,
        },
        update: { customName: name },
        select: { metaName: true, customName: true },
      });
      return contact;
    },
  };
}
