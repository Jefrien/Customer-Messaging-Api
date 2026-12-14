import { errorDetails } from './infrastructure/error-details.ts';
import { createPrismaClient } from './infrastructure/prisma.ts';
import { createRedisWorkerSignal } from './infrastructure/redis-worker-signal.ts';
import { runAgentWorker } from './modules/agent/agent-worker.ts';
import { runAgentPauseExpiryWorker } from './modules/agent/agent-pause-expiry-worker.ts';
import { createOpenAIAgent } from './modules/agent/openai-agent.ts';
import { createAgentReplyRepository } from './modules/agent/prisma-agent-replies.ts';
import { createAgentReplySender } from './modules/agent/send-agent-reply.ts';
import { createWhatsAppCatalogProductSender, createWhatsAppImageSender, createWhatsAppReadReceiptSender, createWhatsAppTextSender } from './modules/whatsapp/cloud-api.ts';
import { createAgentQueue } from './modules/agent/prisma-agent-queue.ts';
import { enqueueAgentTraceEvent } from './modules/agent/agent-trace.ts';
import { createCatalogImageSender } from './modules/agent/send-catalog-image.ts';
import { createProductImageSender } from './modules/agent/send-product-image.ts';
import { createMetaCatalogProductSender } from './modules/agent/send-meta-catalog-product.ts';
import { createCustomerOrder } from './modules/agent/create-customer-order.ts';
import { createConversationAgentControl } from './modules/agent/conversation-agent-control.ts';
import { conversationKey, resolveConversationIdentity } from './modules/conversations/conversation-scope.ts';
import { createConversationPipelineService } from './modules/conversations/conversation-pipeline.ts';
import { createPushDeviceDirectory } from './modules/notifications/push-device-directory.ts';
import { createFirebaseFcmSender } from './modules/notifications/firebase-fcm.ts';
import { runPushNotificationWorker } from './modules/notifications/push-notification-worker.ts';
import { createAgentConfigurationStore, defaultAgentKnowledge, defaultAgentOperationalRules, defaultAgentToolSettings } from './modules/agent/agent-configuration.ts';
import { defaultAgentMenu, defaultAgentMenuCategories } from './modules/agent/agent-menu.ts';
import { defaultAgentCustomTools } from './modules/agent/agent-tools.ts';
import { runCampaignWorker } from './modules/campaigns/campaign-worker.ts';
import { createMetaTemplateSender } from './modules/campaigns/meta-campaigns.ts';

function traceJobEvent(jobId: string, event: Parameters<typeof enqueueAgentTraceEvent>[3]) {
  if (!/^\d+$/.test(jobId)) return;
  const id = BigInt(jobId);
  void db.agentJob.findUnique({ where: { messageRowId: id }, select: { threadKey: true } }).then((job) => {
    if (job) enqueueAgentTraceEvent(db, job.threadKey, id, event);
  }).catch((error: unknown) => {
    console.warn('Could not resolve conversation for agent worker trace', {
      jobId,
      errorName: error instanceof Error ? error.name : 'UnknownError',
    });
  });
}

const {
  DATABASE_URL: databaseUrl,
  REDIS_URL: redisUrl,
  META_ACCESS_TOKEN: metaAccessToken,
  META_CATALOG_ID: metaCatalogId,
  META_WABA_ID: metaWabaId,
  META_PHONE_NUMBER_ID: metaPhoneNumberId,
  OPENAI_API_KEY: openAiApiKey,
  AGENT_ENABLED: agentEnabled = 'false',
  AGENT_MODEL: agentModel = 'gpt-6-luna',
  AGENT_PAYMENT_ACCOUNT_1_NAME: paymentAccount1Name,
  AGENT_PAYMENT_ACCOUNT_1_NUMBER: paymentAccount1Number,
  AGENT_PAYMENT_ACCOUNT_1_HOLDER: paymentAccount1Holder,
  AGENT_PAYMENT_ACCOUNT_2_NAME: paymentAccount2Name,
  AGENT_PAYMENT_ACCOUNT_2_NUMBER: paymentAccount2Number,
  AGENT_PAYMENT_ACCOUNT_2_HOLDER: paymentAccount2Holder,
  AGENT_MENU_IMAGE_URL = 'https://dulcetentaciongt.com/wp-content/uploads/2026/08/Menus-Nuevos.png',
  AGENT_WORKER_CONCURRENCY = '5',
  PUSH_NOTIFICATIONS_ENABLED: pushNotificationsEnabled = 'false',
  FIREBASE_SERVICE_ACCOUNT_PATH: firebaseServiceAccountPath,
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
if (pushNotificationsEnabled !== 'true' && pushNotificationsEnabled !== 'false') {
  throw new Error('PUSH_NOTIFICATIONS_ENABLED must be true or false');
}
if (pushNotificationsEnabled === 'true' && !firebaseServiceAccountPath) {
  throw new Error('Set FIREBASE_SERVICE_ACCOUNT_PATH to enable push notifications');
}
if (agentEnabled === 'true' && !metaAccessToken) {
  throw new Error('Set META_ACCESS_TOKEN to enable agent replies');
}

const db = createPrismaClient(databaseUrl);
const conversationPipeline = createConversationPipelineService(db);
const agentConfiguration = createAgentConfigurationStore(db, async () => ({
  model: agentModel,
  instructions: '',
  operationalRules: defaultAgentOperationalRules,
  knowledge: defaultAgentKnowledge,
  menuImageUrl: AGENT_MENU_IMAGE_URL || null,
  menuItems: defaultAgentMenu,
  menuCategories: defaultAgentMenuCategories,
  tools: defaultAgentToolSettings,
  customTools: defaultAgentCustomTools,
}));
const pushDevices = createPushDeviceDirectory(db);
const redis = redisUrl ? createRedisWorkerSignal(redisUrl) : undefined;
const paymentDetails = [
  paymentAccount1Name && paymentAccount1Number && paymentAccount1Holder && `${paymentAccount1Name}: cuenta ${paymentAccount1Number}; titular: ${paymentAccount1Holder}.`,
  paymentAccount2Name && paymentAccount2Number && paymentAccount2Holder && `${paymentAccount2Name}: cuenta ${paymentAccount2Number}; titular: ${paymentAccount2Holder}.`,
].filter((detail): detail is string => Boolean(detail)).join('\n');
const sendCloudText = metaAccessToken ? createWhatsAppTextSender(metaAccessToken) : undefined;
const sendCloudImage = metaAccessToken ? createWhatsAppImageSender(metaAccessToken) : undefined;
const sendAgentReply = sendCloudText
  ? createAgentReplySender(createAgentReplyRepository(db), sendCloudText)
  : undefined;
const markIncomingReadAndType = metaAccessToken
  ? createWhatsAppReadReceiptSender(metaAccessToken)
  : undefined;
const sendCatalogImage = metaAccessToken && sendCloudImage
  ? createCatalogImageSender(db, sendCloudImage, AGENT_MENU_IMAGE_URL)
  : undefined;
const sendProductImage = sendCloudImage ? createProductImageSender(db, sendCloudImage) : undefined;
const sendMetaProduct = sendCloudText && metaCatalogId && /^\d+$/.test(metaCatalogId)
  ? createMetaCatalogProductSender(db, createWhatsAppCatalogProductSender(metaAccessToken!, fetch), metaCatalogId)
  : undefined;
console.info('Meta catalog product sender configuration', {
  accessTokenConfigured: Boolean(metaAccessToken),
  catalogIdConfigured: Boolean(metaCatalogId && /^\d+$/.test(metaCatalogId)),
  senderConfigured: Boolean(sendMetaProduct),
});
const createOrder = createCustomerOrder(db);
const agentControl = createConversationAgentControl(db);
const shutdown = new AbortController();
process.once('SIGINT', () => shutdown.abort());
process.once('SIGTERM', () => shutdown.abort());

try {
  await db.$connect();
  if (agentEnabled === 'true' && !openAiApiKey && !await agentConfiguration.getOpenAiApiKey()) {
    throw new Error('Configure OPENAI_API_KEY or save an OpenAI API key in CRM settings');
  }
  console.info('Background worker connected');
  const pauseExpiryTask = runAgentPauseExpiryWorker({
    db,
    signal: shutdown.signal,
    logResumed(count) {
      console.info('Automatically resumed conversations after temporary agent pause expired', { count, pauseDurationDays: 5 });
    },
    logError(error) {
      console.error('Agent pause expiry check failed', {
        errorName: error instanceof Error ? error.name : 'UnknownError',
        message: error instanceof Error ? error.message.slice(0, 300) : 'Unknown error',
      });
    },
  });
  const pushTask = pushNotificationsEnabled === 'true'
    ? createFirebaseFcmSender(firebaseServiceAccountPath!, pushDevices).then((send) => {
        console.info('Push notification worker started');
        return runPushNotificationWorker({
          db,
          send,
          signal: shutdown.signal,
          logError(error, jobId) {
            console.error('Push notification worker error', {
              phase: jobId ? 'send' : 'poll',
              jobId,
              ...errorDetails(error),
            });
          },
        });
      })
    : undefined;
  const campaignTask = metaAccessToken && metaWabaId && metaPhoneNumberId
    ? runCampaignWorker({ db, send: createMetaTemplateSender(metaAccessToken), accessToken: metaAccessToken, wabaId: metaWabaId, phoneNumberId: metaPhoneNumberId, signal: shutdown.signal, logger: console })
    : undefined;
  if (!campaignTask) console.info('Campaign worker idle; configure META_ACCESS_TOKEN, META_WABA_ID, and META_PHONE_NUMBER_ID to enable campaigns');
  let agentTask: Promise<void> | undefined;
  if (agentEnabled === 'true') {
    console.info('Agent worker started', {
      concurrency,
    });
    agentTask = runAgentWorker({
      queue: createAgentQueue(db, new Date()),
      agent: createOpenAIAgent({
        apiKey: openAiApiKey!, db, model: agentModel, paymentDetails, sendCatalogImage, sendProductImage, sendMetaCatalogProduct: sendMetaProduct, sendCustomMessage: sendCloudText, sendCustomImage: sendCloudImage, configuration: agentConfiguration,
        onThinking: markIncomingReadAndType && (async (message) => {
          const marked = await markIncomingReadAndType(message.phoneNumberId, message.id, true);
          if (!marked) {
            console.warn('WhatsApp read receipt or typing indicator was not confirmed', {
              wamid: message.id,
              phoneNumberId: message.phoneNumberId,
            });
          }
          return marked;
        }),
        createOrder,
        movePipeline: conversationPipeline.move,
        markConversationPersonal: conversationPipeline.markPersonal,
      }),
      concurrency,
      signal: shutdown.signal,
      waitForWork: redis?.wait,
      reply: sendAgentReply && (async (job, text, signal) => {
        const result = await sendAgentReply(job, text, signal);
        const context = { jobId: String(job.id), ...result };
        const identity = resolveConversationIdentity(job.message);
        if (identity) {
          enqueueAgentTraceEvent(db, conversationKey(identity), job.id, {
            event: 'agent.reply',
            level: result.outcome === 'accepted' ? 'INFO' : result.outcome === 'rejected' ? 'ERROR' : 'WARNING',
            summary: `Envío de respuesta: ${result.outcome}`,
            details: {
              outcome: result.outcome,
              ...(result.outcome === 'accepted' ? { wamid: result.wamid } : {}),
              ...('providerCode' in result && typeof result.providerCode === 'number' ? { providerCode: result.providerCode } : {}),
            },
          });
        }
        if (result.outcome === 'unknown' || result.outcome === 'rejected' || result.outcome === 'lease-lost') {
          console.warn('Agent reply did not complete', context);
        } else {
          console.info('Agent reply outcome', context);
        }
      }),
      pauseThread: async (job) => {
        const identity = resolveConversationIdentity(job.message);
        if (!identity) throw new Error('Cannot hand off a conversation without a valid identity');
        await agentControl.pause(identity);
      },
      logSkipped(id, reason) {
        console.info('Agent job skipped', { jobId: String(id), reason });
        traceJobEvent(String(id), {
          event: 'agent.job.skipped', level: 'WARNING', summary: `Mensaje omitido: ${reason}`, details: { reason },
        });
      },
      logCompleted({ id, attempts, message }) {
        console.info('Agent job processed', {
          jobId: String(id),
          attempt: attempts,
          wamid: message.id,
          phoneNumberId: message.phoneNumberId,
        });
        const identity = resolveConversationIdentity(message);
        if (identity) enqueueAgentTraceEvent(db, conversationKey(identity), id, {
          event: 'agent.job.completed', level: 'INFO', summary: 'Procesamiento del mensaje completado', details: { attempt: attempts },
        });
      },
      logError(context, error) {
        console.error('Agent worker error', {
          ...context,
          ...(error === undefined ? {} : errorDetails(error)),
        });
        if (!context.jobId) return;
        traceJobEvent(context.jobId, {
          event: 'agent.worker.error', level: 'ERROR', summary: `Error del worker durante ${context.phase}`,
          details: {
            phase: context.phase,
            ...(context.attempt === undefined ? {} : { attempt: context.attempt }),
            ...(context.outcome ? { outcome: context.outcome } : {}),
            ...(context.reason ? { reason: context.reason } : {}),
            ...(error instanceof Error ? { errorName: error.name, errorMessage: error.message.slice(0, 400) } : {}),
          },
        });
      },
    });
  } else {
    console.info('Agent worker idle; queued messages will wait until AGENT_ENABLED=true');
  }
  await Promise.all([pauseExpiryTask, agentTask, pushTask, campaignTask].filter((task): task is Promise<void> => Boolean(task)));
} finally {
  await db.$disconnect();
}
