import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import Fastify from 'fastify';
import test, { after, afterEach, before } from 'node:test';
import { createPrismaClient } from '../src/infrastructure/prisma.ts';
import { createAgentQueue } from '../src/modules/agent/prisma-agent-queue.ts';
import { createMessageRepository } from '../src/modules/conversations/prisma-message-repository.ts';
import { createConversationPipelineService } from '../src/modules/conversations/conversation-pipeline.ts';
import { conversationKey } from '../src/modules/conversations/conversation-scope.ts';
import type { ConversationEvent, IncomingMessage } from '../src/modules/conversations/conversation-event.ts';
import { ordersRoutes } from '../src/modules/orders/orders.routes.ts';
import { createWebhookService } from '../src/modules/whatsapp/webhook.service.ts';
import { cleanTestIdentity, newTestIdentity } from './integration-support.ts';

const databaseUrl = process.env.TEST_DATABASE_URL;
const db = databaseUrl ? createPrismaClient(databaseUrl) : null;
const createdIdentities = new Set<string>();

function identityFor(accountId: string) {
  const identity = { accountId, phoneNumberId: 'phone-integration', peer: { kind: 'phone', value: '50255550000' } } as const;
  createdIdentities.add(JSON.stringify(identity));
  return identity;
}

function makeIncoming(identity: ReturnType<typeof identityFor>, wamid: string): ConversationEvent {
  const message: IncomingMessage = {
    accountId: identity.accountId,
    phoneNumberId: identity.phoneNumberId,
    id: wamid,
    type: 'text',
    origin: 'CUSTOMER',
    peerPhone: identity.peer.value,
    peerUserId: null,
    peerParentUserId: null,
    timestamp: new Date(),
    payload: { text: { body: 'Hola' } },
  };
  return { kind: 'message', message };
}

function sign(body: Buffer, secret: string) {
  return `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
}

const integrationTest = databaseUrl ? test : test.skip;

before(async () => {
  if (!db) return;
  await db.$connect();
  await db.$queryRaw`SELECT 1`;
});

afterEach(async () => {
  if (!db) return;
  for (const encodedIdentity of createdIdentities) {
    const identity = JSON.parse(encodedIdentity) as Parameters<typeof cleanTestIdentity>[1];
    await cleanTestIdentity(db, identity);
  }
  createdIdentities.clear();
});

after(async () => {
  await db?.$disconnect();
});

integrationTest('persists webhook messages once and lets a manual WhatsApp echo pause the agent', async () => {
  assert.ok(db);
  const identity = identityFor(`integration-${randomUUID()}`);
  const secret = `secret-${randomUUID()}`;
  const repository = createMessageRepository(db, { agentEnabled: true, agentMessageDebounceMs: 0 });
  const webhook = createWebhookService({ verifyToken: 'verify', appSecret: secret, handleEvent: repository });
  const payload = {
    object: 'whatsapp_business_account',
    entry: [{ id: identity.accountId, changes: [
      { field: 'messages', value: {
        metadata: { phone_number_id: identity.phoneNumberId },
        messages: [{ id: `wamid.customer.${randomUUID()}`, from: identity.peer.value, timestamp: '1796400000', type: 'text', text: { body: 'Hola' } }],
      } },
      { field: 'smb_message_echoes', value: {
        metadata: { phone_number_id: identity.phoneNumberId },
        message_echoes: [{ id: `wamid.echo.${randomUUID()}`, to: identity.peer.value, timestamp: '1796400001', type: 'text', text: { body: 'Te atiendo' } }],
      } },
    ] }],
  };
  const body = Buffer.from(JSON.stringify(payload));
  const signature = sign(body, secret);

  assert.equal(await webhook.receive(body, signature), 'accepted');
  assert.equal(await webhook.receive(body, signature), 'accepted');
  const messages = await db.whatsAppMessage.findMany({ where: { accountId: identity.accountId } });
  assert.equal(messages.length, 2);
  assert.deepEqual(messages.map((message) => message.origin).sort(), ['CUSTOMER', 'WHATSAPP_BUSINESS_APP']);
  assert.equal(await db.agentJob.count({ where: { message: { accountId: identity.accountId } } }), 1);
  const control = await db.agentThread.findUnique({ where: { threadKey: conversationKey(identity) } });
  assert.ok(control?.pausedAt, 'manual echo should record operator takeover');
});

integrationTest('resets debounce on new messages, waits for the quiet window, then completes the ready batch', async () => {
  assert.ok(db);
  const identity = identityFor(`integration-${randomUUID()}`);
  const debounceMs = 220;
  const repository = createMessageRepository(db, { agentEnabled: true, agentMessageDebounceMs: debounceMs });
  const queue = createAgentQueue(db);
  const wamids = [0, 1, 2].map((index) => `wamid.batch.${randomUUID()}.${index}`);

  await repository(makeIncoming(identity, wamids[0]!));
  await repository(makeIncoming(identity, wamids[1]!));
  await delay(140);
  await repository(makeIncoming(identity, wamids[2]!));
  assert.equal(await queue.claim(), undefined, 'jobs must stay unavailable before the reset debounce expires');
  await delay(110);
  assert.equal(await queue.claim(), undefined, 'the later message must restart the quiet window for earlier jobs');
  await delay(150);

  const claimed = await queue.claim();
  assert.equal(claimed?.kind, 'claimed');
  if (!claimed || claimed.kind !== 'claimed') return;
  const messages = await db.whatsAppMessage.findMany({
    where: { accountId: identity.accountId }, orderBy: { rowId: 'asc' }, select: { rowId: true },
  });
  assert.equal(messages.length, 3);
  assert.equal(claimed.contextThroughRowId, messages[2]?.rowId);
  assert.equal(await queue.finish(claimed, true), 'completed');
  const jobs = await db.agentJob.findMany({
    where: { message: { accountId: identity.accountId } }, select: { finishedAt: true },
  });
  assert.equal(jobs.length, 3);
  assert.ok(jobs.every((job) => job.finishedAt !== null));
});

integrationTest('registering an order through the authenticated route moves its conversation to won once', async () => {
  assert.ok(db);
  const identity = newTestIdentity();
  createdIdentities.add(JSON.stringify(identity));
  const reference = `IT-${randomUUID().slice(0, 12)}`;
  const order = await db.customerOrder.create({
    data: {
      reference,
      sourceWamid: `wamid.order.${randomUUID()}`,
      accountId: identity.accountId,
      phoneNumberId: identity.phoneNumberId,
      threadKey: conversationKey(identity),
      peerPhone: identity.peer.value,
      customerName: 'Prueba de integración',
      status: 'PLACED',
      paymentStatus: 'NOT_REQUIRED',
      requestedAt: new Date(Date.now() + 86_400_000),
      fulfillment: 'pickup',
      subtotal: 90,
      total: 90,
      items: { create: [{ productCode: 'test-cake', name: 'Pastel prueba', quantity: 1, unitPrice: 90, lineTotal: 90, options: {} }] },
    },
  });
  const app = Fastify();
  await app.register(ordersRoutes, {
    db,
    auth: { authenticate: async (token: string) => token === 'a'.repeat(43) ? { id: 'test-admin', email: 'test@example.com', role: 'ADMIN' as const } : undefined } as never,
  });

  try {
    const response = await app.inject({
      method: 'PATCH',
      url: `/orders/${order.id}/register`,
      headers: { authorization: `Bearer ${'a'.repeat(43)}` },
    });
    assert.equal(response.statusCode, 200);
    assert.ok(JSON.parse(response.body).registeredAt);
    const entry = await db.conversationPipelineEntry.findUnique({ where: { threadKey: conversationKey(identity) } });
    assert.equal(entry?.stage, 'WON');
    const activities = await db.conversationActivity.findMany({ where: { threadKey: conversationKey(identity) } });
    assert.equal(activities.length, 1);
    assert.equal(activities[0]?.summary, 'El equipo movió la conversación a Ganado / registrado.');

    const repeated = await app.inject({
      method: 'PATCH', url: `/orders/${order.id}/register`,
      headers: { authorization: `Bearer ${'a'.repeat(43)}` },
    });
    assert.equal(repeated.statusCode, 200);
    assert.equal(await db.conversationActivity.count({ where: { threadKey: conversationKey(identity) } }), 1);
  } finally {
    await app.close();
  }
});
