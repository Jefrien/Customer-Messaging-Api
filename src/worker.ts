import { createPrismaClient } from './infrastructure/prisma.ts';
import { createRedisWorkerSignal } from './infrastructure/redis-worker-signal.ts';
import { runAgentWorker } from './modules/agent/agent-worker.ts';
import { createAgentQueue } from './modules/agent/prisma-agent-queue.ts';

const { DATABASE_URL: databaseUrl, REDIS_URL: redisUrl, AGENT_WORKER_CONCURRENCY = '5' } = process.env;
if (!databaseUrl) {
  throw new Error('Set DATABASE_URL');
}

const concurrency = Number(AGENT_WORKER_CONCURRENCY);
if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 50) {
  throw new Error('AGENT_WORKER_CONCURRENCY must be an integer from 1 to 50');
}

const db = createPrismaClient(databaseUrl);
const redis = redisUrl ? createRedisWorkerSignal(redisUrl) : undefined;
const shutdown = new AbortController();
process.once('SIGINT', () => shutdown.abort());
process.once('SIGTERM', () => shutdown.abort());

try {
  await db.$connect();
  console.info('Agent worker started', { concurrency });
  await runAgentWorker({
    queue: createAgentQueue(db),
    agent: {
      async onIncomingMessage(message, signal) {
        signal.throwIfAborted();
        console.info('Agent job processed', { wamid: message.id, phoneNumberId: message.phoneNumberId });
      },
    },
    concurrency,
    signal: shutdown.signal,
    waitForWork: redis?.wait,
    logError: (error) => console.error('Agent worker error', { name: error instanceof Error ? error.name : 'UnknownError' }),
  });
} finally {
  await db.$disconnect();
}
