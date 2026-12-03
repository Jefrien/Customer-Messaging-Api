import type { IncomingMessage } from '../conversations/conversation-event.ts';

export interface Agent {
  onIncomingMessage(message: IncomingMessage, signal: AbortSignal, messageRowId?: bigint): Promise<string | void>;
}
