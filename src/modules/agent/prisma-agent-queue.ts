import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '../../generated/prisma/client.ts';
import type { IncomingMessage } from '../conversations/conversation-event.ts';

export const agentJobLeaseMs = 60_000;
const maxAttempts = 5;

interface ClaimedAgentJob {
  id: bigint;
  leaseToken: string;
  attempts: number;
  message: IncomingMessage;
}

export function createAgentQueue(db: PrismaClient) {
  return {
    claim: (): Promise<ClaimedAgentJob | undefined> => db.$transaction(async (tx) => {
      const [next] = await tx.$queryRaw<{ messageRowId: bigint }[]>`
        SELECT job.messageRowId
        FROM AgentJob AS job
        WHERE job.finishedAt IS NULL AND job.availableAt <= CURRENT_TIMESTAMP(3)
          AND NOT EXISTS (
            SELECT 1 FROM AgentJob AS previous
            WHERE previous.threadKey = job.threadKey
              AND previous.finishedAt IS NULL
              AND previous.messageRowId < job.messageRowId
          )
        ORDER BY job.messageRowId
        LIMIT 1
        FOR UPDATE SKIP LOCKED
      `;
      if (!next) {
        return;
      }

      const leaseToken = randomUUID();
      const job = await tx.agentJob.update({
        where: next,
        data: { leaseToken, attempts: { increment: 1 }, availableAt: new Date(Date.now() + agentJobLeaseMs) },
        include: { message: true },
      });
      const { accountId, phoneNumberId, wamid, type, peerPhone, peerUserId, peerParentUserId, sentAt, payload } = job.message;
      if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
        await tx.agentJob.update({
          where: next,
          data: { finishedAt: new Date(), failedAt: new Date(), leaseToken: null },
        });
        return;
      }

      return {
        id: next.messageRowId,
        leaseToken,
        attempts: job.attempts,
        message: {
          accountId, phoneNumberId, id: wamid, type, peerPhone, peerUserId, peerParentUserId,
          timestamp: sentAt, payload, origin: 'CUSTOMER',
        },
      };
    }, { isolationLevel: 'ReadCommitted' }),

    async renew(job: ClaimedAgentJob) {
      const now = new Date();
      const result = await db.agentJob.updateMany({
        where: { messageRowId: job.id, leaseToken: job.leaseToken, availableAt: { gt: now }, finishedAt: null },
        data: { availableAt: new Date(now.getTime() + agentJobLeaseMs) },
      });
      return result.count === 1;
    },

    async finish(job: ClaimedAgentJob, succeeded: boolean) {
      const now = new Date();
      const exhausted = !succeeded && job.attempts >= maxAttempts;
      const result = await db.agentJob.updateMany({
        where: { messageRowId: job.id, leaseToken: job.leaseToken, availableAt: { gt: now }, finishedAt: null },
        data: {
          leaseToken: null,
          finishedAt: succeeded || exhausted ? now : null,
          failedAt: exhausted ? now : null,
          availableAt: succeeded || exhausted ? now : new Date(now.getTime() + 2 ** (job.attempts - 1) * 1_000),
        },
      });
      return result.count === 1;
    },
  };
}

export type AgentQueue = ReturnType<typeof createAgentQueue>;
