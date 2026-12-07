import assert from 'node:assert/strict';
import test from 'node:test';
import type { PrismaClient } from '../src/generated/prisma/client.ts';
import { createMessageRepository } from '../src/modules/conversations/prisma-message-repository.ts';
import type { ConversationEvent, IncomingMessage } from '../src/modules/conversations/conversation-event.ts';

type RawCall = { sql: string; values: unknown[] };

function createDatabaseStub() {
  const rawCalls: RawCall[] = [];
  const savedMessages: Array<Record<string, unknown>> = [];
  const tx = {
    $executeRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      rawCalls.push({ sql: strings.join('?'), values });
      return 1;
    },
    agentThread: { findUnique: async () => null },
    whatsAppCampaignRecipient: { findFirst: async () => null },
    whatsAppMessage: {
      create: async (args: { data: Record<string, unknown> }) => {
        savedMessages.push(args.data);
        return { receivedAt: new Date('2026-12-04T18:00:00.000Z') };
      },
    },
  };
  const db = {
    $transaction: async <T>(operation: (transaction: typeof tx) => Promise<T>) => operation(tx),
  };
  return { db: db as unknown as PrismaClient, rawCalls, savedMessages };
}

function incomingMessage(id: string): ConversationEvent {
  const message: IncomingMessage = {
    accountId: 'business-account-1',
    phoneNumberId: 'phone-number-1',
    id,
    type: 'text',
    origin: 'CUSTOMER',
    peerPhone: '50255550000',
    peerUserId: null,
    peerParentUserId: null,
    timestamp: new Date('2026-12-04T18:00:00.000Z'),
    payload: { text: { body: 'Hola' } },
  };
  return { kind: 'message', message };
}

test('sets a ten-second debounce for each incoming message so newer messages restart the window', async () => {
  const stub = createDatabaseStub();
  let notifyCount = 0;
  const repository = createMessageRepository(stub.db, {
    agentEnabled: true,
    notify: () => { notifyCount += 1; },
  });

  await repository(incomingMessage('wamid.1'));
  await repository(incomingMessage('wamid.2'));
  await repository(incomingMessage('wamid.3'));

  const debounceUpdates = stub.rawCalls.filter(({ sql }) => sql.includes('UPDATE AgentJob'));
  assert.equal(debounceUpdates.length, 3);
  for (const update of debounceUpdates) {
    assert.match(update.sql, /DATE_ADD\(CURRENT_TIMESTAMP\(3\), INTERVAL \? MICROSECOND\)/);
    assert.equal(update.values[0], 10_000_000);
  }
  assert.equal(stub.savedMessages.length, 3);
  assert.equal(notifyCount, 3);
  assert.ok(stub.savedMessages.every((message) => Boolean(message.agentJob)));
});

test('uses the configured debounce duration and does not queue when the agent is disabled', async () => {
  const custom = createDatabaseStub();
  const customRepository = createMessageRepository(custom.db, { agentEnabled: true, agentMessageDebounceMs: 250 });
  await customRepository(incomingMessage('wamid.custom'));
  const customUpdate = custom.rawCalls.find(({ sql }) => sql.includes('UPDATE AgentJob'));
  assert.equal(customUpdate?.values[0], 250_000);

  const disabled = createDatabaseStub();
  const disabledRepository = createMessageRepository(disabled.db, { agentEnabled: false });
  await disabledRepository(incomingMessage('wamid.disabled'));
  assert.equal(disabled.rawCalls.some(({ sql }) => sql.includes('UPDATE AgentJob')), false);
  assert.equal(disabled.savedMessages[0]?.agentJob, undefined);
});
