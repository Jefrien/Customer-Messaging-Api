import type { PrismaClient } from '../../generated/prisma/client.ts';
import type { ConversationIdentity } from '../conversations/conversation-reader.ts';
import { conversationFilter, lockConversation } from '../conversations/conversation-scope.ts';
import type { OutgoingMessage } from '../conversations/conversation-event.ts';
import { isAgentJobAllowed, readAgentControl } from './conversation-agent-control.ts';
import type { ClaimedAgentJob } from './prisma-agent-queue.ts';

type ReplyReservation = 'lease-lost' | 'already-reserved' | 'suppressed' | 'reserved';

export function createAgentReplyRepository(db: PrismaClient) {
  return {
    reserve(job: ClaimedAgentJob, identity: ConversationIdentity) {
      return db.$transaction<ReplyReservation>(async (tx) => {
        const { id: jobId, leaseToken, message } = job;
        // Manual replies acquire the same lock when they are saved.
        const threadKey = await lockConversation(tx, identity);
        const owner = await tx.agentJob.findFirst({
          where: { messageRowId: jobId, leaseToken, availableAt: { gt: new Date() }, finishedAt: null },
          select: { message: { select: { receivedAt: true } }, reply: { select: { state: true } } },
        });
        if (!owner) {
          return 'lease-lost';
        }
        if (owner.reply) {
          return 'already-reserved';
        }

        const control = await readAgentControl(tx, threadKey);
        if ((control?.contextResetAfterRowId ?? null) !== job.contextResetAfterRowId) {
          await tx.agentReply.create({ data: { jobId, state: 'SUPPRESSED' } });
          return 'suppressed';
        }
        if (!isAgentJobAllowed(control, owner.message.receivedAt)) {
          await tx.agentReply.create({ data: { jobId, state: 'SUPPRESSED' } });
          return 'suppressed';
        }

        const newer = message.timestamp
          ? { OR: [
              { sentAt: { gt: message.timestamp } },
              { sentAt: { equals: message.timestamp }, rowId: { gt: jobId } },
              { sentAt: null, rowId: { gt: jobId } },
            ] }
          : { rowId: { gt: jobId } };
        const manual = await tx.whatsAppMessage.findFirst({
          where: {
            ...conversationFilter(identity),
            ...newer,
            origin: { in: ['WHATSAPP_BUSINESS_APP', 'CLOUD_API'] },
            agentReply: { is: null },
            agentToolExecution: { is: null },
          },
          select: { rowId: true },
        });

        await tx.agentReply.create({
          data: { jobId, state: manual ? 'SUPPRESSED' : 'SENDING' },
        });
        return manual ? 'suppressed' : 'reserved';
      }, { isolationLevel: 'ReadCommitted' });
    },

    async accept(jobId: bigint, { id: wamid, timestamp: sentAt, ...message }: OutgoingMessage) {
      // Keep the provider ID even if writing the history row fails afterwards.
      await db.agentReply.update({ where: { jobId }, data: { state: 'ACCEPTED', providerWamid: wamid } });
      await db.agentReply.update({
        where: { jobId },
        data: { outgoing: { create: { ...message, wamid, sentAt } } },
      });
    },

    async finish(jobId: bigint, state: 'UNKNOWN' | 'REJECTED', providerCode?: number) {
      await db.agentReply.update({ where: { jobId }, data: { state, providerCode } });
    },
  };
}
