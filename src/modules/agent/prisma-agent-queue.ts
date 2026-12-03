import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '../../generated/prisma/client.ts';
import { isAgentJobAllowed, readAgentControl } from './conversation-agent-control.ts';
import type { IncomingMessage } from '../conversations/conversation-event.ts';

export const agentJobLeaseMs = 60_000;
const maxAttempts = 5;

export interface ClaimedAgentJob {
  kind: 'claimed';
  id: bigint;
  leaseToken: string;
  attempts: number;
  message: IncomingMessage;
}

interface SkippedAgentJob {
  kind: 'skipped';
  id: bigint;
  reason: 'operator-control' | 'before-agent-start' | 'test-mode-phone-mismatch';
}

interface DiscardedAgentJob {
  kind: 'discarded';
  id: bigint;
  attempts: number;
  reason: 'attempts-exhausted' | 'invalid-payload';
}

export function createAgentQueue(db: PrismaClient, ignoreMessagesBefore?: Date, testPhoneNumber?: string) {
  return {
    claim: (): Promise<ClaimedAgentJob | DiscardedAgentJob | SkippedAgentJob | undefined> => db.$transaction(async (tx) => {
      const [next] = await tx.$queryRaw<{
        messageRowId: bigint;
        attempts: number;
        threadKey: string;
        receivedAt: Date;
        peerPhone: string | null;
      }[]>`
        SELECT job.messageRowId, job.attempts, job.threadKey, message.receivedAt, message.peerPhone
        FROM AgentJob AS job
        JOIN WhatsAppMessage AS message ON message.rowId = job.messageRowId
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

      const where = { messageRowId: next.messageRowId };
      if (ignoreMessagesBefore && next.receivedAt < ignoreMessagesBefore) {
        await tx.agentJob.update({ where, data: { finishedAt: new Date(), leaseToken: null } });
        return { kind: 'skipped', id: next.messageRowId, reason: 'before-agent-start' };
      }

      if (testPhoneNumber && next.peerPhone?.replace(/\D/g, '') !== testPhoneNumber) {
        await tx.agentJob.update({ where, data: { finishedAt: new Date(), leaseToken: null } });
        return { kind: 'skipped', id: next.messageRowId, reason: 'test-mode-phone-mismatch' };
      }

      const control = await readAgentControl(tx, next.threadKey);
      if (!isAgentJobAllowed(control, next.receivedAt)) {
        await tx.agentJob.update({ where, data: { finishedAt: new Date(), leaseToken: null } });
        return { kind: 'skipped', id: next.messageRowId, reason: 'operator-control' };
      }

      if (next.attempts >= maxAttempts) {
        // A worker may have exited during its last attempt without recording the result.
        const now = new Date();
        await tx.agentJob.update({ where, data: { finishedAt: now, failedAt: now, leaseToken: null } });
        return { kind: 'discarded', id: next.messageRowId, attempts: next.attempts, reason: 'attempts-exhausted' };
      }

      const leaseToken = randomUUID();
      const job = await tx.agentJob.update({
        where,
        data: { leaseToken, attempts: { increment: 1 }, availableAt: new Date(Date.now() + agentJobLeaseMs) },
        include: { message: true },
      });
      const { accountId, phoneNumberId, wamid, type, peerPhone, peerUserId, peerParentUserId, sentAt, payload } = job.message;
      if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
        const now = new Date();
        await tx.agentJob.update({ where, data: { finishedAt: now, failedAt: now, leaseToken: null } });
        return { kind: 'discarded', id: next.messageRowId, attempts: job.attempts, reason: 'invalid-payload' };
      }

      return {
        kind: 'claimed',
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
      if (result.count === 0) {
        return 'lease-lost';
      }
      if (succeeded) {
        return 'completed';
      }
      return exhausted ? 'failed' : 'retry';
    },
  };
}

export type AgentQueue = ReturnType<typeof createAgentQueue>;
