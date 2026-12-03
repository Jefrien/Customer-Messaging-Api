import { createHash } from 'node:crypto';
import type { Prisma } from '../../generated/prisma/client.ts';
import type { ConversationIdentity } from './conversation-reader.ts';

export function conversationFilter({ accountId, phoneNumberId, peer }: ConversationIdentity) {
  return {
    accountId,
    phoneNumberId,
    ...(peer.kind === 'bsuid' ? { peerUserId: peer.value } : { peerUserId: null, peerPhone: peer.value }),
  };
}

export function resolveConversationIdentity(message: {
  accountId: string;
  phoneNumberId: string;
  peerUserId: string | null;
  peerPhone: string | null;
}): ConversationIdentity | undefined {
  const { accountId, phoneNumberId, peerUserId, peerPhone } = message;
  if (peerUserId) {
    return { accountId, phoneNumberId, peer: { kind: 'bsuid', value: peerUserId } };
  }
  if (peerPhone) {
    return { accountId, phoneNumberId, peer: { kind: 'phone', value: peerPhone } };
  }
}

export function conversationKey({ accountId, phoneNumberId, peer }: ConversationIdentity) {
  return createHash('sha256')
    .update(JSON.stringify([accountId, phoneNumberId, peer.kind, peer.value]))
    .digest('hex');
}

export async function lockConversation(tx: Prisma.TransactionClient, identity: ConversationIdentity) {
  const threadKey = conversationKey(identity);

  // MySQL holds the row lock until the surrounding transaction finishes.
  await tx.$executeRaw`
    INSERT INTO AgentThread (threadKey) VALUES (${threadKey})
    ON DUPLICATE KEY UPDATE threadKey = ${threadKey}
  `;
  return threadKey;
}
