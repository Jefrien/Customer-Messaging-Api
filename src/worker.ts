import { errorDetails } from './infrastructure/error-details.ts';
import { createPrismaClient } from './infrastructure/prisma.ts';
import { createRedisWorkerSignal } from './infrastructure/redis-worker-signal.ts';
import { runAgentWorker } from './modules/agent/agent-worker.ts';
import { createOpenAIAgent } from './modules/agent/openai-agent.ts';
import { createAgentReplyRepository } from './modules/agent/prisma-agent-replies.ts';
import { createAgentReplySender } from './modules/agent/send-agent-reply.ts';
import { createWhatsAppTextSender } from './modules/whatsapp/cloud-api.ts';
import { createAgentQueue } from './modules/agent/prisma-agent-queue.ts';

const {
  DATABASE_URL: databaseUrl,
  REDIS_URL: redisUrl,
  META_ACCESS_TOKEN: metaAccessToken,
  OPENAI_API_KEY: openAiApiKey,
  AGENT_ENABLED: agentEnabled = 'false',
  AGENT_MODEL: agentModel = 'gpt-6-luna',
  AGENT_TEST_MODE: agentTestMode = 'false',
  AGENT_TEST_PHONE_NUMBER: agentTestPhoneNumber,
  AGENT_BANRURAL_ACCOUNT_NUMBER: banruralAccountNumber,
  AGENT_BANRURAL_ACCOUNT_HOLDER: banruralAccountHolder,
  AGENT_BI_ACCOUNT_NUMBER: biAccountNumber,
  AGENT_BI_ACCOUNT_HOLDER: biAccountHolder,
  AGENT_WORKER_CONCURRENCY = '5',
} = process.env;
if (!databaseUrl) {
  throw new Error('Set DATABASE_URL');
}

const concurrency = Number(AGENT_WORKER_CONCURRENCY);
if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 50) {
  throw new Error('AGENT_WORKER_CONCURRENCY must be an integer from 1 to 50');
}
if (agentEnabled !== 'true' && agentEnabled !== 'false') {
  throw new Error('AGENT_ENABLED must be true or false');
}
if (agentTestMode !== 'true' && agentTestMode !== 'false') {
  throw new Error('AGENT_TEST_MODE must be true or false');
}
const normalizedTestPhoneNumber = agentTestPhoneNumber?.replace(/\D/g, '');
if (agentTestMode === 'true' && (!normalizedTestPhoneNumber || normalizedTestPhoneNumber.length < 8 || normalizedTestPhoneNumber.length > 15)) {
  throw new Error('Set AGENT_TEST_PHONE_NUMBER to a valid phone number when AGENT_TEST_MODE=true');
}
if (agentEnabled === 'true' && !openAiApiKey) {
  throw new Error('Set OPENAI_API_KEY to enable the AI agent');
}
if (agentEnabled === 'true' && !metaAccessToken) {
  throw new Error('Set META_ACCESS_TOKEN to enable agent replies');
}

const db = createPrismaClient(databaseUrl);
const redis = redisUrl ? createRedisWorkerSignal(redisUrl) : undefined;
const paymentDetails = [
  banruralAccountNumber && banruralAccountHolder && `Banrural, cuenta de ahorro en quetzales: ${banruralAccountNumber}; titular: ${banruralAccountHolder}.`,
  biAccountNumber && biAccountHolder && `Banco Industrial, cuenta monetaria en quetzales: ${biAccountNumber}; titular: ${biAccountHolder}.`,
].filter((detail): detail is string => Boolean(detail)).join('\n');
const sendAgentReply = metaAccessToken
  ? createAgentReplySender(createAgentReplyRepository(db), createWhatsAppTextSender(metaAccessToken))
  : undefined;
const shutdown = new AbortController();
process.once('SIGINT', () => shutdown.abort());
process.once('SIGTERM', () => shutdown.abort());

try {
  await db.$connect();
  console.info('Agent worker started', { concurrency });
  if (agentEnabled) {
    const ignoreMessagesBefore = new Date();
    const testPhoneNumber = agentTestMode === 'true' ? normalizedTestPhoneNumber : undefined;
    console.info('Agent response scope', { testMode: agentTestMode === 'true', testPhoneConfigured: Boolean(testPhoneNumber) });
    await runAgentWorker({
      queue: createAgentQueue(db, ignoreMessagesBefore, testPhoneNumber),
      agent: createOpenAIAgent({ apiKey: openAiApiKey!, db, model: agentModel, paymentDetails }),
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
      logSkipped(id, reason) {
        console.info('Agent job skipped', { jobId: String(id), reason });
      },
      logCompleted({ id, attempts, message }) {
        console.info('Agent job processed', { jobId: String(id), attempt: attempts, wamid: message.id, phoneNumberId: message.phoneNumberId });
      },
      logError(context, error) {
        console.error('Agent worker error', { ...context, ...(error === undefined ? {} : errorDetails(error)) });
      },
    });
  } else {
    console.info('Agent worker idle; queued messages will wait until AGENT_ENABLED=true');
    await new Promise<void>((resolve) => shutdown.signal.addEventListener('abort', () => resolve(), { once: true }));
  }
} finally {
  await db.$disconnect();
}
