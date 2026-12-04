import assert from 'node:assert/strict';
import test from 'node:test';
import type { Prisma } from '../src/generated/prisma/client.ts';
import { moveConversationPipeline } from '../src/modules/conversations/conversation-pipeline.ts';
import type { ConversationIdentity } from '../src/modules/conversations/conversation-reader.ts';

const identity: ConversationIdentity = {
  accountId: 'business-account-1',
  phoneNumberId: 'phone-number-1',
  peer: { kind: 'phone', value: '50255550000' },
};

function transactionStub(previous: { stage: string; lostReason: string | null } | null = null) {
  const rawSql: string[] = [];
  const upserts: unknown[] = [];
  const activities: Array<{ data: Record<string, unknown> }> = [];
  const tx = {
    $executeRaw: async (strings: TemplateStringsArray) => { rawSql.push(strings.join('?')); return 1; },
    conversationPipelineEntry: {
      findUnique: async () => previous,
      upsert: async (args: unknown) => { upserts.push(args); return args; },
    },
    conversationActivity: {
      create: async (args: { data: Record<string, unknown> }) => { activities.push(args); return args; },
    },
  };
  return { tx: tx as unknown as Prisma.TransactionClient, rawSql, upserts, activities };
}

test('does not let the agent mark a conversation as won', async () => {
  const stub = transactionStub();
  const result = await moveConversationPipeline(stub.tx, identity, { actor: 'AGENT', stage: 'WON' });

  assert.deepEqual(result, { status: 'forbidden' });
  assert.equal(stub.rawSql.length, 0);
  assert.equal(stub.upserts.length, 0);
  assert.equal(stub.activities.length, 0);
});

test('requires a loss reason before saving a lost opportunity', async () => {
  const stub = transactionStub();
  const result = await moveConversationPipeline(stub.tx, identity, { actor: 'AGENT', stage: 'LOST' });

  assert.deepEqual(result, { status: 'invalid' });
  assert.equal(stub.upserts.length, 0);
  assert.equal(stub.activities.length, 0);
});

test('writes a private activity when the agent moves a conversation to a quote', async () => {
  const stub = transactionStub();
  const result = await moveConversationPipeline(stub.tx, identity, { actor: 'AGENT', stage: 'QUOTED' });

  assert.equal(result.status, 'updated');
  assert.equal(result.stage, 'QUOTED');
  assert.equal(stub.upserts.length, 1);
  assert.equal(stub.activities.length, 1);
  assert.deepEqual(stub.activities[0]?.data, {
    threadKey: result.threadKey,
    actor: 'AGENT',
    event: 'PIPELINE_STAGE_CHANGED',
    summary: 'El agente movió la conversación a Cotización enviada.',
    details: { fromStage: null, toStage: 'QUOTED', lostReason: null },
  });
});

test('records a lost reason and keeps the activity internal to the conversation log', async () => {
  const stub = transactionStub({ stage: 'QUOTED', lostReason: null });
  await moveConversationPipeline(stub.tx, identity, {
    actor: 'STAFF', stage: 'LOST', lostReason: 'PRICE', note: 'El cliente decidió no continuar.',
  });

  assert.equal(stub.activities.length, 1);
  assert.equal(stub.activities[0]?.data.actor, 'STAFF');
  assert.equal(stub.activities[0]?.data.summary, 'El equipo movió la conversación a Perdido.');
  assert.deepEqual(stub.activities[0]?.data.details, {
    fromStage: 'QUOTED', toStage: 'LOST', lostReason: 'PRICE', note: 'El cliente decidió no continuar.',
  });
  assert.equal('send' in stub.tx, false);
});

test('does not create duplicate activity for an unchanged stage', async () => {
  const stub = transactionStub({ stage: 'QUOTED', lostReason: null });
  const result = await moveConversationPipeline(stub.tx, identity, { actor: 'AGENT', stage: 'QUOTED' });

  assert.equal(result.status, 'unchanged');
  assert.equal(stub.upserts.length, 1);
  assert.equal(stub.activities.length, 0);
});

test('allows staff to mark a conversation as won after registering an order', async () => {
  const stub = transactionStub({ stage: 'ORDER_DRAFT', lostReason: null });
  const result = await moveConversationPipeline(stub.tx, identity, { actor: 'STAFF', stage: 'WON' });

  assert.equal(result.status, 'updated');
  assert.equal(result.stage, 'WON');
  assert.equal(stub.activities[0]?.data.summary, 'El equipo movió la conversación a Ganado / registrado.');
});
