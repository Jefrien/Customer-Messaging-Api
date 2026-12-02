import type { JsonValue } from './conversation-event.ts';

export interface ConversationIdentity {
  accountId: string;
  phoneNumberId: string;
  peer: { kind: 'bsuid' | 'phone'; value: string };
}

export interface ConversationMessage {
  rowId: bigint;
  wamid: string;
  origin: 'CUSTOMER' | 'WHATSAPP_BUSINESS_APP' | 'CLOUD_API';
  type: string;
  sentAt: Date | null;
  receivedAt: Date;
  payload: JsonValue;
}

export interface ConversationMessageWithStatus extends ConversationMessage {
  deliveryStatus: { status: string; occurredAt: Date | null } | null;
}

export interface ConversationSummary {
  identity: ConversationIdentity;
  peerPhone: string | null;
  peerUserId: string | null;
  latestMessage: ConversationMessage;
}

export interface ConversationPage {
  snapshot: bigint;
  before?: bigint;
  limit: number;
}

export interface ConversationReader {
  latestRowId(): Promise<bigint>;
  list(page: ConversationPage): Promise<ConversationSummary[]>;
  exists(identity: ConversationIdentity): Promise<boolean>;
  hasIncomingMessage(identity: ConversationIdentity, wamid: string): Promise<boolean>;
  recipientDetails(identity: ConversationIdentity): Promise<{
    peerPhone: string | null;
    peerParentUserId: string | null;
  } | null>;
  messages(identity: ConversationIdentity, before: bigint | undefined, limit: number): Promise<ConversationMessageWithStatus[]>;
}
