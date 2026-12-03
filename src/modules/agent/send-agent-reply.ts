import { resolveConversationIdentity } from '../conversations/conversation-scope.ts';
import { outgoingTextMessage } from '../conversations/send-conversation-message.ts';
import type { SendText } from '../conversations/send-conversation-message.ts';
import type { createAgentReplyRepository } from './prisma-agent-replies.ts';
import type { ClaimedAgentJob } from './prisma-agent-queue.ts';

export function createAgentReplySender(repository: ReturnType<typeof createAgentReplyRepository>, sendText: SendText) {
  return async (job: ClaimedAgentJob, text: string, signal: AbortSignal) => {
    signal.throwIfAborted();
    const identity = resolveConversationIdentity(job.message);
    if (!identity || !text.trim() || [...text].length > 4096) {
      throw new Error('Invalid agent reply');
    }

    const reservation = await repository.reserve(job, identity);
    if (reservation !== 'reserved') {
      return { outcome: reservation };
    }

    if (signal.aborted) {
      // A committed reservation is never replayed, including after a timeout or a crash.
      await repository.finish(job.id, 'UNKNOWN');
      return { outcome: 'unknown' as const };
    }

    const result = await sendText(identity, text, signal);
    switch (result.kind) {
      case 'accepted':
        await repository.accept(job.id, outgoingTextMessage(identity, job.message, result.wamid, text));
        return { outcome: 'accepted' as const, wamid: result.wamid };
      case 'rejected':
        await repository.finish(job.id, 'REJECTED', result.providerCode);
        return { outcome: 'rejected' as const, providerCode: result.providerCode };
      case 'unknown':
        await repository.finish(job.id, 'UNKNOWN');
        return { outcome: 'unknown' as const };
    }
  };
}
