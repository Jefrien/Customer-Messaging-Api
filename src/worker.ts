import { errorDetails } from './infrastructure/error-details.ts';
import { createPrismaClient } from './infrastructure/prisma.ts';
import { createRedisWorkerSignal } from './infrastructure/redis-worker-signal.ts';
import { runAgentWorker } from './modules/agent/agent-worker.ts';
import { createAgentReplyRepository } from './modules/agent/prisma-agent-replies.ts';
import { createAgentReplySender } from './modules/agent/send-agent-reply.ts';
import { createWhatsAppTextSender } from './modules/whatsapp/cloud-api.ts';
import { createAgentQueue } from './modules/agent/prisma-agent-queue.ts';

const {
  DATABASE_URL: databaseUrl,
  REDIS_URL: redisUrl,
  META_ACCESS_TOKEN: metaAccessToken,
  AGENT_WORKER_CONCURRENCY = '5',
} = process.env;
if (!databaseUrl) {
  throw new Error('Set DATABASE_URL');
}

const concurrency = Number(AGENT_WORKER_CONCURRENCY);
if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 50) {
  throw new Error('AGENT_WORKER_CONCURRENCY must be an integer from 1 to 50');
}

const db = createPrismaClient(databaseUrl);
const redis = redisUrl ? createRedisWorkerSignal(redisUrl) : undefined;
const sendAgentReply = metaAccessToken
  ? createAgentReplySender(createAgentReplyRepository(db), createWhatsAppTextSender(metaAccessToken))
  : undefined;
const shutdown = new AbortController();
process.once('SIGINT', () => shutdown.abort());
process.once('SIGTERM', () => shutdown.abort());

try {
  await db.$connect();
  console.info('Agent worker started', { concurrency });
  await runAgentWorker({
    queue: createAgentQueue(db),
    agent: {
      async onIncomingMessage(_message, signal) {
        signal.throwIfAborted();
      },
    },
    concurrency,
    signal: shutdown.signal,
    waitForWork: redis?.wait,
    reply: sendAgentReply && (async (job, text, signal) => {
      const result = await sendAgentReply(job, text, signal);
      const context = { jobId: String(job.id), ...result };
      if (result.outcome === 'unknown' || result.outcome === 'rejected' || result.outcome === 'lease-lost') {
        console.warn('Agent reply did not complete', context);
      } else {
        console.info('Agent reply outcome', context);
      }
    }),
    logSkipped(id) {
      console.info('Agent job skipped because the operator took control', { jobId: String(id) });
    },
    logCompleted({ id, attempts, message }) {
      console.info('Agent job processed', { jobId: String(id), attempt: attempts, wamid: message.id, phoneNumberId: message.phoneNumberId });
    },
    logError(context, error) {
      console.error('Agent worker error', { ...context, ...(error === undefined ? {} : errorDetails(error)) });
    },
  });
} finally {
  await db.$disconnect();
}
