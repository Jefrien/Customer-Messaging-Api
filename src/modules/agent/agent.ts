import type { IncomingMessage } from '../conversations/conversation-event.ts';

export interface Agent {
  onIncomingMessage(message: IncomingMessage, signal: AbortSignal): Promise<string | void>;
}
