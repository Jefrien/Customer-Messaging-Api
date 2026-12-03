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
  contextResetAfterRowId: bigint | null;
  contextThroughRowId: bigint;
  threadKey: string;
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

export function createAgentQueue(db: PrismaClient, ignoreMessagesBefore?: Date) {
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

      const runtimeSettings = await tx.agentRuntimeSettings.findUnique({ where: { id: 'primary' } });
      const testPhoneNumber = runtimeSettings?.testModeEnabled ? runtimeSettings.testPhoneNumber : null;
      if (runtimeSettings?.testModeEnabled && (!testPhoneNumber || next.peerPhone?.replace(/\D/g, '') !== testPhoneNumber)) {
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

      const [batch] = await tx.$queryRaw<{ contextThroughRowId: bigint }[]>`
        SELECT COALESCE(MAX(messageRowId), ${next.messageRowId}) AS contextThroughRowId
        FROM AgentJob
        WHERE threadKey = ${next.threadKey} AND finishedAt IS NULL AND leaseToken IS NULL
          AND availableAt <= CURRENT_TIMESTAMP(3)
      `;

      const leaseToken = randomUUID();
      const job = await tx.agentJob.update({
        where,
        data: { leaseToken, attempts: { increment: 1 } },
        include: { message: true },
      });
      // Claiming uses the database clock, so lease deadlines must use it too.
      await tx.$executeRaw`
        UPDATE AgentJob
        SET availableAt = DATE_ADD(CURRENT_TIMESTAMP(3), INTERVAL ${agentJobLeaseMs * 1_000} MICROSECOND)
        WHERE messageRowId = ${next.messageRowId} AND leaseToken = ${leaseToken}
      `;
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
        contextResetAfterRowId: control?.contextResetAfterRowId ?? null,
        contextThroughRowId: batch.contextThroughRowId,
        threadKey: next.threadKey,
        message: {
          accountId, phoneNumberId, id: wamid, type, peerPhone, peerUserId, peerParentUserId,
          timestamp: sentAt, payload, origin: 'CUSTOMER',
        },
      };
    }, { isolationLevel: 'ReadCommitted' }),

    async renew(job: ClaimedAgentJob) {
      const renewed = await db.$executeRaw`
        UPDATE AgentJob
        SET availableAt = DATE_ADD(CURRENT_TIMESTAMP(3), INTERVAL ${agentJobLeaseMs * 1_000} MICROSECOND)
        WHERE messageRowId = ${job.id} AND leaseToken = ${job.leaseToken}
          AND availableAt > CURRENT_TIMESTAMP(3) AND finishedAt IS NULL
      `;
      return renewed === 1;
    },

    async finish(job: ClaimedAgentJob, succeeded: boolean) {
      const exhausted = !succeeded && job.attempts >= maxAttempts;
      const completed = succeeded || exhausted;
      const retryDelayMicroseconds = 2 ** (job.attempts - 1) * 1_000_000;
      const updated = await db.$transaction(async (tx) => {
        const count = await tx.$executeRaw`
          UPDATE AgentJob
          SET leaseToken = NULL,
              finishedAt = IF(${completed}, CURRENT_TIMESTAMP(3), NULL),
              failedAt = IF(${exhausted}, CURRENT_TIMESTAMP(3), NULL),
              availableAt = IF(
                ${completed},
                CURRENT_TIMESTAMP(3),
                DATE_ADD(CURRENT_TIMESTAMP(3), INTERVAL ${retryDelayMicroseconds} MICROSECOND)
              )
          WHERE messageRowId = ${job.id} AND leaseToken = ${job.leaseToken}
            AND availableAt > CURRENT_TIMESTAMP(3) AND finishedAt IS NULL
        `;
        if (count === 1 && succeeded && job.contextThroughRowId > job.id) {
          await tx.$executeRaw`
            UPDATE AgentJob
            SET finishedAt = CURRENT_TIMESTAMP(3), leaseToken = NULL
            WHERE threadKey = ${job.threadKey} AND messageRowId > ${job.id}
              AND messageRowId <= ${job.contextThroughRowId} AND finishedAt IS NULL AND leaseToken IS NULL
          `;
        }
        return count;
      }, { isolationLevel: 'ReadCommitted' });
      if (updated === 0) {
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
