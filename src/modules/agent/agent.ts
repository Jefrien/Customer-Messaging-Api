import type { IncomingMessage } from '../conversations/conversation-event.ts';
import type { ClaimedAgentJob } from './prisma-agent-queue.ts';

export interface Agent {
  onIncomingMessage(message: IncomingMessage, signal: AbortSignal, job?: ClaimedAgentJob): Promise<string | void>;
}
