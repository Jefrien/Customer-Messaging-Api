import type { ConversationIdentity, ConversationReader } from './conversation-reader.ts';
import type { HandleConversationEvent, OutgoingMessage } from './conversation-event.ts';

export type SendTextResult =
  | { kind: 'accepted'; wamid: string }
  | { kind: 'rejected'; providerCode?: number }
  | { kind: 'unknown' };

export type SendText = (identity: ConversationIdentity, text: string, signal?: AbortSignal) => Promise<SendTextResult>;

export type ConversationSendResult =
  | { kind: 'not-found' }
  | { kind: 'stored' | 'accepted-without-history'; wamid: string }
  | Exclude<SendTextResult, { kind: 'accepted' }>;

export function createConversationSender(
  reader: Pick<ConversationReader, 'recipientDetails'>,
  sendText: SendText,
  save: HandleConversationEvent,
): (identity: ConversationIdentity, text: string) => Promise<ConversationSendResult> {
  return async (identity, text) => {
    const details = await reader.recipientDetails(identity);
    if (!details) {
      return { kind: 'not-found' };
    }

    const result = await sendText(identity, text);
    if (result.kind !== 'accepted') {
      return result;
    }

    const { wamid } = result;
    try {
      await save({ kind: 'message', message: outgoingTextMessage(identity, details, wamid, text) });
    } catch {
      // Meta already accepted the message. Preserve that outcome for the caller.
      return { kind: 'accepted-without-history', wamid };
    }

    return { kind: 'stored', wamid };
  };
}

export function outgoingTextMessage(
  identity: ConversationIdentity,
  details: { peerPhone: string | null; peerParentUserId: string | null },
  wamid: string,
  text: string,
): OutgoingMessage {
  const { accountId, phoneNumberId, peer } = identity;
  const recipient = peer.kind === 'bsuid' ? { to_user_id: peer.value } : { to: peer.value };
  return {
    accountId,
    phoneNumberId,
    id: wamid,
    origin: 'CLOUD_API',
    type: 'text',
    peerUserId: peer.kind === 'bsuid' ? peer.value : null,
    peerPhone: details.peerPhone,
    peerParentUserId: details.peerParentUserId,
    timestamp: new Date(),
    payload: { id: wamid, type: 'text', text: { body: text }, ...recipient },
  };
}
