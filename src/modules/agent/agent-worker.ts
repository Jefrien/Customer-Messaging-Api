import { setTimeout as delay } from 'node:timers/promises';
import type { Agent } from './agent.ts';
import { agentJobLeaseMs } from './prisma-agent-queue.ts';
import type { AgentQueue } from './prisma-agent-queue.ts';

interface AgentWorkerOptions {
  queue: AgentQueue;
  agent: Agent;
  concurrency: number;
  signal: AbortSignal;
  waitForWork?: (signal: AbortSignal) => Promise<void>;
  logError: (error: unknown) => void;
}

export async function runAgentWorker(options: AgentWorkerOptions) {
  const { queue, agent, concurrency, signal, waitForWork, logError } = options;
  const active = new Set<Promise<void>>();
  let redisRetryAt = 0;

  async function processJob(job: NonNullable<Awaited<ReturnType<AgentQueue['claim']>>>) {
    const controller = new AbortController();
    const renew = async () => {
      while (!controller.signal.aborted) {
        await delay(agentJobLeaseMs / 3, undefined, { signal: controller.signal });
        if (!await queue.renew(job)) {
          throw new Error(`Lost lease for agent job ${job.id}`);
        }
      }
    };
    const lease = renew().catch((error: unknown) => {
      if (!controller.signal.aborted) {
        controller.abort(error);
        logError(error);
      }
    });
    let succeeded = false;
    try {
      await agent.onIncomingMessage(job.message, controller.signal);
      succeeded = true;
    } catch (error) {
      logError(error);
    } finally {
      controller.abort();
      await lease;
    }
    if (!await queue.finish(job, succeeded)) {
      logError(new Error(`Could not finalize agent job ${job.id}; lease no longer owned`));
    }
  }

  try {
    while (!signal.aborted) {
      try {
        const job = active.size < concurrency ? await queue.claim() : undefined;
        if (job) {
          const task = processJob(job).catch(logError).finally(() => active.delete(task));
          active.add(task);
          continue;
        }

        if (active.size >= concurrency) {
          await Promise.race(active);
          continue;
        }

        if (waitForWork && Date.now() >= redisRetryAt) {
          try {
            await waitForWork(signal);
            continue;
          } catch (error) {
            if (signal.aborted) {
              break;
            }
            redisRetryAt = Date.now() + 30_000;
            logError(error);
          }
        }
      } catch (error) {
        logError(error);
      }

      await delay(1_000, undefined, { signal }).catch((error: unknown) => {
        if (!signal.aborted) {
          throw error;
        }
      });
    }
  } finally {
    await Promise.all(active);
  }
}
