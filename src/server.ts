import { createConversationAgentControl } from './modules/agent/conversation-agent-control.ts';
import { createConversationSender } from './modules/conversations/send-conversation-message.ts';
import { createWhatsAppReadReceiptSender, createWhatsAppTextSender } from './modules/whatsapp/cloud-api.ts';
import { createConversationReader } from './modules/conversations/prisma-conversation-reader.ts';
import { createPrismaContactDirectory } from './modules/conversations/prisma-contact-directory.ts';
import { createWhatsAppMediaLibrary } from './modules/whatsapp/media-library.ts';
import { createMediaCachingEventHandler } from './modules/whatsapp/cache-message-media.ts';
import { createPushDeviceDirectory } from './modules/notifications/push-device-directory.ts';
import { createRedisWorkerSignal } from './infrastructure/redis-worker-signal.ts';
import { createPrismaClient } from './infrastructure/prisma.ts';
import { createMessageRepository } from './modules/conversations/prisma-message-repository.ts';
import { buildApp } from './app.ts';
import { createStaffAuthService } from './modules/auth/staff-auth.ts';
import { createAgentConfigurationStore, defaultAgentKnowledge, defaultAgentOperationalRules, defaultAgentToolSettings } from './modules/agent/agent-configuration.ts';
import { defaultAgentMenu, defaultAgentMenuCategories } from './modules/agent/agent-menu.ts';
import { defaultAgentCustomTools } from './modules/agent/agent-tools.ts';

const {
  META_WEBHOOK_VERIFY_TOKEN: verifyToken,
  META_APP_SECRET: appSecret,
  DATABASE_URL: databaseUrl,
  CONVERSATIONS_API_TOKEN: conversationsToken,
  META_ACCESS_TOKEN: metaAccessToken,
  META_CATALOG_ID: metaCatalogId,
  META_WABA_ID: metaWabaId,
  META_PHONE_NUMBER_ID: metaPhoneNumberId,
  AGENT_PAYMENT_ACCOUNT_1_NAME: paymentAccount1Name,
  AGENT_PAYMENT_ACCOUNT_1_NUMBER: paymentAccount1Number,
  AGENT_PAYMENT_ACCOUNT_1_HOLDER: paymentAccount1Holder,
  AGENT_PAYMENT_ACCOUNT_2_NAME: paymentAccount2Name,
  AGENT_PAYMENT_ACCOUNT_2_NUMBER: paymentAccount2Number,
  AGENT_PAYMENT_ACCOUNT_2_HOLDER: paymentAccount2Holder,
  WHATSAPP_MEDIA_DIR: whatsappMediaDirectory,
  REDIS_URL: redisUrl,
  AGENT_QUEUE_ENABLED: agentQueueEnabled,
  AGENT_MESSAGE_DEBOUNCE_MS: agentMessageDebounceMsRaw = '10000',
  PUSH_NOTIFICATIONS_ENABLED: pushNotificationsEnabled = 'false',
  AGENT_MODEL: agentModel = 'gpt-6-luna',
  AGENT_MENU_IMAGE_URL: agentMenuImageUrl = 'https://dulcetentaciongt.com/wp-content/uploads/2026/08/Menus-Nuevos.png',
  CRM_ALLOWED_ORIGINS: allowedOrigins = 'capacitor://localhost,https://localhost,http://localhost,http://localhost:5173',
  HOST: host = '127.0.0.1',
  PORT = '3000',
  AGENT_PRODUCT_MEDIA_DIR: productMediaDirectory,
  AGENT_PRODUCT_MEDIA_PUBLIC_BASE_URL: productMediaPublicBaseUrl = 'https://crm.dulcetentaciongt.com',
} = process.env;

if (!verifyToken || !appSecret) {
  throw new Error('Set META_WEBHOOK_VERIFY_TOKEN and META_APP_SECRET');
}

const port = Number(PORT);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be an integer from 1 to 65535');
}

if (!databaseUrl) {
  throw new Error('Set DATABASE_URL');
}
if (pushNotificationsEnabled !== 'true' && pushNotificationsEnabled !== 'false') {
  throw new Error('PUSH_NOTIFICATIONS_ENABLED must be true or false');
}
const agentMessageDebounceMs = Number(agentMessageDebounceMsRaw);
if (!Number.isInteger(agentMessageDebounceMs) || agentMessageDebounceMs < 0 || agentMessageDebounceMs > 60_000) {
  throw new Error('AGENT_MESSAGE_DEBOUNCE_MS must be an integer from 0 to 60000');
}

const db = createPrismaClient(databaseUrl);
const reader = createConversationReader(db);
const contacts = createPrismaContactDirectory(db);
const media = metaAccessToken ? createWhatsAppMediaLibrary(metaAccessToken, whatsappMediaDirectory || undefined) : undefined;
const staffAuth = createStaffAuthService(db);
const agentConfiguration = createAgentConfigurationStore(db, async () => ({
  model: agentModel,
  instructions: '',
  operationalRules: defaultAgentOperationalRules,
  knowledge: defaultAgentKnowledge,
  menuImageUrl: agentMenuImageUrl || null,
  menuItems: defaultAgentMenu,
  menuCategories: defaultAgentMenuCategories,
  tools: defaultAgentToolSettings,
  customTools: defaultAgentCustomTools,
}));
const pushDevices = createPushDeviceDirectory(db);
const messageQueues = {
  agentEnabled: agentQueueEnabled === 'true',
  agentMessageDebounceMs,
  notificationsEnabled: pushNotificationsEnabled === 'true',
  notify: redisUrl ? createRedisWorkerSignal(redisUrl).notify : undefined,
};
const save = createMessageRepository(db, messageQueues);
const handleWebhookEvent = media
  ? createMediaCachingEventHandler(save, media, (context) => console.warn('WhatsApp media cache failed', context))
  : save;
const agentControl = createConversationAgentControl(db);
const paymentDetails = [
  paymentAccount1Name && paymentAccount1Number && paymentAccount1Holder && `${paymentAccount1Name}: cuenta ${paymentAccount1Number}; titular: ${paymentAccount1Holder}.`,
  paymentAccount2Name && paymentAccount2Number && paymentAccount2Holder && `${paymentAccount2Name}: cuenta ${paymentAccount2Number}; titular: ${paymentAccount2Holder}.`,
].filter((detail): detail is string => Boolean(detail)).join('\n');
const send = metaAccessToken
  ? createConversationSender(reader, createWhatsAppTextSender(metaAccessToken), save)
  : undefined;
const markRead = metaAccessToken ? createWhatsAppReadReceiptSender(metaAccessToken) : undefined;
const app = buildApp({
  verifyToken,
  appSecret,
  handleEvent: handleWebhookEvent,
}, true, { reader, contacts, media, token: conversationsToken, auth: staffAuth, send, markRead, agentControl, db },
allowedOrigins.split(',').map((origin) => origin.trim()).filter(Boolean),
{ db, auth: staffAuth, devices: pushDevices, agentConfiguration, productMediaDirectory, productMediaPublicBaseUrl, metaAccessToken, metaCatalogId, metaWabaId, metaPhoneNumberId, paymentDetails });

app.addHook('onClose', async () => { await db.$disconnect(); });

await db.$connect();
await app.listen({ host, port });
