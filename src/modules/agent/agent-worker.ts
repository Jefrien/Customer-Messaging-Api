import { setTimeout as delay } from 'node:timers/promises';
import type { Agent } from './agent.ts';
import { agentJobLeaseMs } from './prisma-agent-queue.ts';
import type { AgentQueue, ClaimedAgentJob } from './prisma-agent-queue.ts';

interface AgentWorkerOptions {
  queue: AgentQueue;
  agent: Agent;
  concurrency: number;
  signal: AbortSignal;
  waitForWork?: (signal: AbortSignal) => Promise<void>;
  logError: (context: AgentWorkerErrorContext, error?: unknown) => void;
  reply?: (job: ClaimedAgentJob, text: string, signal: AbortSignal) => Promise<void>;
  pauseThread?: (job: ClaimedAgentJob) => Promise<void>;
  logCompleted?: (job: ClaimedAgentJob) => void;
  logSkipped?: (id: bigint, reason: 'operator-control' | 'before-agent-start' | 'test-mode-phone-mismatch') => void;
}

interface AgentWorkerErrorContext {
  phase: 'claim' | 'redis-wakeup' | 'renew' | 'process' | 'finalize';
  jobId?: string;
  attempt?: number;
  outcome?: 'retry' | 'failed' | 'lease-lost';
  reason?: 'attempts-exhausted' | 'invalid-payload';
}

export async function runAgentWorker(options: AgentWorkerOptions) {
  const { queue, agent, concurrency, signal, waitForWork, logError, logCompleted, logSkipped, reply } = options;
  const active = new Set<Promise<void>>();
  let redisRetryAt = 0;

  async function processJob(job: ClaimedAgentJob) {
    const context = { jobId: String(job.id), attempt: job.attempts };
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
        logError({ phase: 'renew', ...context }, error);
      }
    });
    let succeeded = false;
    let processingError: unknown;
    try {
      const result = await agent.onIncomingMessage(job.message, controller.signal, job);
      const text = typeof result === 'string' ? result : result?.text;
      const pauseThreadAfterReply = typeof result === 'object' && result !== null && result.pauseThreadAfterReply === true;
      if (pauseThreadAfterReply) {
        if (!options.pauseThread) throw new Error('Agent requested human handoff but thread pausing is not configured');
        try {
          if (text !== undefined) {
            if (!reply) throw new Error('Agent reply sending is not configured');
            await reply(job, text, controller.signal);
          }
        } finally {
          await options.pauseThread(job);
        }
        console.info('Agent conversation handed off', { jobId: String(job.id), wamid: job.message.id });
      } else if (text !== undefined) {
        if (!reply) {
          throw new Error('Agent reply sending is not configured');
        }
        await reply(job, text, controller.signal);
      }
      succeeded = true;
    } catch (error) {
      processingError = error;
    } finally {
      controller.abort();
      await lease;
    }
    const outcome = await queue.finish(job, succeeded);
    if (outcome === 'completed') {
      logCompleted?.(job);
    } else {
      logError({ phase: outcome === 'lease-lost' ? 'finalize' : 'process', ...context, outcome }, processingError);
    }
  }

  try {
    while (!signal.aborted) {
      try {
        const job = active.size < concurrency ? await queue.claim() : undefined;
        if (job?.kind === 'skipped') {
          logSkipped?.(job.id, job.reason);
          continue;
        }

        if (job?.kind === 'discarded') {
          logError({ phase: 'claim', jobId: String(job.id), attempt: job.attempts, outcome: 'failed', reason: job.reason });
          continue;
        }

        if (job) {
          const task = processJob(job)
            .catch((error: unknown) => logError({ phase: 'finalize', jobId: String(job.id), attempt: job.attempts }, error))
            .finally(() => active.delete(task));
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
            logError({ phase: 'redis-wakeup' }, error);
          }
        }
      } catch (error) {
        logError({ phase: 'claim' }, error);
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
