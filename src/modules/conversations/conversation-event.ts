export type JsonValue = null | boolean | number | string | JsonObject | JsonValue[];
export interface JsonObject {
  readonly [key: string]: JsonValue | undefined;
}

interface MessageIdentity {
  accountId: string;
  phoneNumberId: string;
  id: string;
  timestamp: Date | null;
  payload: JsonObject;
}

interface Message extends MessageIdentity {
  type: string;
  peerPhone: string | null;
  peerUserId: string | null;
  peerParentUserId: string | null;
  profileName?: string | null;
}

export interface IncomingMessage extends Message {
  origin: 'CUSTOMER';
}

export interface OutgoingMessage extends Message {
  origin: 'WHATSAPP_BUSINESS_APP' | 'CLOUD_API';
}

export type ConversationEvent =
  | { kind: 'message'; message: IncomingMessage | OutgoingMessage }
  | ({ kind: 'status'; status: string } & MessageIdentity)
  | ({ kind: 'change'; change: 'EDIT' | 'REVOKE'; originalId: string } & MessageIdentity)
  | { kind: 'event'; accountId: string; field: string; value: JsonValue };

export type HandleConversationEvent = (event: ConversationEvent) => Promise<void>;
