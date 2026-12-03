import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type { PrismaClient } from '../../generated/prisma/client.ts';
import { conversationId } from '../conversations/conversation-pagination.ts';
import { conversationKey, resolveConversationIdentity } from '../conversations/conversation-scope.ts';
import type { createFirebaseFcmSender } from './firebase-fcm.ts';

const maximumAttempts = 8;
const leaseDurationMs = 120_000;

interface Job {
  messageRowId: bigint;
  leaseToken: string;
  attempts: number;
}

function messageName(contact: { customName: string | null; metaName: string | null } | null, phone: string | null, userId: string | null) {
  return contact?.customName || contact?.metaName || phone || userId || 'Contacto';
}

export async function runPushNotificationWorker(options: {
  db: PrismaClient;
  send: Awaited<ReturnType<typeof createFirebaseFcmSender>>;
  signal: AbortSignal;
  logError: (error: unknown, job?: string) => void;
}) {
  const { db, send, signal, logError } = options;

  async function claim(): Promise<Job | undefined> {
    return db.$transaction(async (tx) => {
      const jobs = await tx.$queryRaw<{ messageRowId: bigint }[]>`
        SELECT messageRowId
        FROM PushNotificationJob
        WHERE finishedAt IS NULL AND failedAt IS NULL AND availableAt <= CURRENT_TIMESTAMP(3)
        ORDER BY availableAt, messageRowId
        LIMIT 1
        FOR UPDATE SKIP LOCKED
      `;
      const candidate = jobs[0];
      if (!candidate) return;
      const leaseToken = randomUUID();
      const job = await tx.pushNotificationJob.update({
        where: { messageRowId: candidate.messageRowId },
        data: { attempts: { increment: 1 }, leaseToken, availableAt: new Date(Date.now() + leaseDurationMs) },
        select: { messageRowId: true, attempts: true },
      });
      return { ...job, leaseToken };
    }, { isolationLevel: 'ReadCommitted' });
  }

  async function complete(job: Job) {
    await db.pushNotificationJob.updateMany({
      where: { messageRowId: job.messageRowId, leaseToken: job.leaseToken, finishedAt: null },
      data: { finishedAt: new Date(), leaseToken: null },
    });
  }

  async function retry(job: Job) {
    const failed = job.attempts >= maximumAttempts;
    const delayMs = Math.min(5 * 60_000, 1_000 * 2 ** Math.min(job.attempts, 8));
    await db.pushNotificationJob.updateMany({
      where: { messageRowId: job.messageRowId, leaseToken: job.leaseToken, finishedAt: null },
      data: {
        failedAt: failed ? new Date() : null,
        availableAt: new Date(Date.now() + delayMs),
        leaseToken: null,
      },
    });
  }

  while (!signal.aborted) {
    try {
      const job = await claim();
      if (job) {
        try {
          const message = await db.whatsAppMessage.findUnique({
            where: { rowId: job.messageRowId },
            select: { accountId: true, phoneNumberId: true, wamid: true, origin: true, peerPhone: true, peerUserId: true },
          });
          if (!message || message.origin !== 'CUSTOMER') {
            await complete(job);
            continue;
          }
          const identity = resolveConversationIdentity(message);
          if (!identity) {
            await complete(job);
            continue;
          }
          const threadKey = conversationKey(identity);
          const readState = await db.conversationReadState.findUnique({ where: { threadKey }, select: { readThroughRowId: true } });
          if (readState && readState.readThroughRowId >= job.messageRowId) {
            await complete(job);
            continue;
          }
          const contact = await db.whatsAppContact.findUnique({ where: { threadKey }, select: { customName: true, metaName: true } });
          await send({
            title: `Nuevo mensaje de ${messageName(contact, message.peerPhone, message.peerUserId)}`,
            body: 'Abre la bandeja para responder.',
            conversationId: conversationId(identity),
            wamid: message.wamid,
          });
          await complete(job);
          continue;
        } catch (error) {
          logError(error, String(job.messageRowId));
          await retry(job);
          continue;
        }
      }
      await delay(1_000, undefined, { signal }).catch((error: unknown) => {
        if (!signal.aborted) throw error;
      });
    } catch (error) {
      if (!signal.aborted) logError(error);
      await delay(1_000, undefined, { signal }).catch(() => undefined);
    }
  }
}
