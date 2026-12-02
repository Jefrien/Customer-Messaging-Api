import { createConversationReader } from './modules/conversations/prisma-conversation-reader.ts';
import { createPrismaClient } from './infrastructure/prisma.ts';
import { createMessageRepository } from './modules/conversations/prisma-message-repository.ts';
import { buildApp } from './app.ts';

const {
  META_WEBHOOK_VERIFY_TOKEN: verifyToken,
  META_APP_SECRET: appSecret,
  DATABASE_URL: databaseUrl,
  CONVERSATIONS_API_TOKEN: conversationsToken,
  HOST: host = '127.0.0.1',
  PORT = '3000',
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

const db = createPrismaClient(databaseUrl);
const app = buildApp({
  verifyToken,
  appSecret,
  handleEvent: createMessageRepository(db),
}, true, { reader: createConversationReader(db), token: conversationsToken });

app.addHook('onClose', async () => { await db.$disconnect(); });

await db.$connect();
await app.listen({ host, port });
