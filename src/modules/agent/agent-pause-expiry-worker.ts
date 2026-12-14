import { setTimeout as delay } from 'node:timers/promises';
import type { PrismaClient } from '../../generated/prisma/client.ts';

const pauseDurationMs = 5 * 24 * 60 * 60 * 1_000;
const pollIntervalMs = 60_000;

export async function runAgentPauseExpiryWorker(options: {
  db: PrismaClient;
  signal: AbortSignal;
  logResumed: (count: number) => void;
  logError: (error: unknown) => void;
}) {
  const { db, signal, logResumed, logError } = options;

  while (!signal.aborted) {
    try {
      const now = new Date();
      const result = await db.agentThread.updateMany({
        where: {
          pausedAt: { lte: new Date(now.getTime() - pauseDurationMs) },
          permanentlyDisabledAt: null,
        },
        data: { pausedAt: null, resumedAt: now },
      });
      if (result.count > 0) logResumed(result.count);
    } catch (error) {
      logError(error);
    }

    try {
      await delay(pollIntervalMs, undefined, { signal });
    } catch (error) {
      if (!signal.aborted) throw error;
    }
  }
}
