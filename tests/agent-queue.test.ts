import assert from 'node:assert/strict';
import test from 'node:test';
import type { PrismaClient } from '../src/generated/prisma/client.ts';
import { createAgentQueue, type ClaimedAgentJob } from '../src/modules/agent/prisma-agent-queue.ts';

test('claims the oldest ready message with the whole ready batch and completes its follow-ups together', async () => {
  const readQueries: string[] = [];
  const writeQueries: Array<{ sql: string; values: unknown[] }> = [];
  const tx = {
    $queryRaw: async (strings: TemplateStringsArray) => {
      const sql = strings.join('?');
      readQueries.push(sql);
      if (sql.includes('SELECT job.messageRowId')) {
        return [{
          messageRowId: 101n,
          attempts: 0,
          threadKey: 'conversation-thread-key',
          receivedAt: new Date('2026-12-04T18:00:00.000Z'),
          peerPhone: '50255550000',
        }];
      }
      return [{ contextThroughRowId: 103n }];
    },
    $executeRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      writeQueries.push({ sql: strings.join('?'), values });
      return 1;
    },
    agentRuntimeSettings: { findUnique: async () => null },
    agentThread: { findUnique: async () => null },
    agentJob: {
      update: async () => ({
        attempts: 1,
        message: {
          accountId: 'business-account-1', phoneNumberId: 'phone-number-1',
          wamid: 'wamid.batch.first', type: 'text', peerPhone: '50255550000',
          peerUserId: null, peerParentUserId: null, sentAt: null,
          payload: { text: { body: 'Hola' } },
        },
      }),
    },
  };
  const db = {
    $transaction: async <T>(operation: (transaction: typeof tx) => Promise<T>) => operation(tx),
  };
  const queue = createAgentQueue(db as unknown as PrismaClient);

  const claimed = await queue.claim();
  assert.equal(claimed?.kind, 'claimed');
  if (!claimed || claimed.kind !== 'claimed') return;
  assert.equal(claimed.id, 101n);
  assert.equal(claimed.contextThroughRowId, 103n);
  assert.equal(readQueries.length, 2);
  assert.match(readQueries[0] ?? '', /ORDER BY job\.messageRowId\s+LIMIT 1\s+FOR UPDATE SKIP LOCKED/);

  const outcome = await queue.finish(claimed as ClaimedAgentJob, true);
  assert.equal(outcome, 'completed');
  const batchCompletion = writeQueries.find(({ sql }) => sql.includes('messageRowId > ?'));
  assert.ok(batchCompletion, 'expected successful completion to finish the rest of the claimed context batch');
  assert.deepEqual(batchCompletion.values.slice(-3), ['conversation-thread-key', 101n, 103n]);
});
