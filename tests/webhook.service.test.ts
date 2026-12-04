import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import { createWebhookService } from '../src/modules/whatsapp/webhook.service.ts';
import type { ConversationEvent } from '../src/modules/conversations/conversation-event.ts';

const verifyToken = 'test-verify-token';
const appSecret = 'test-meta-app-secret';

function signedBody(value: unknown) {
  const body = Buffer.from(JSON.stringify(value));
  const signature = `sha256=${createHmac('sha256', appSecret).update(body).digest('hex')}`;
  return { body, signature };
}

function webhookPayload() {
  return {
    object: 'whatsapp_business_account',
    entry: [{
      id: 'business-account-1',
      changes: [
        {
          field: 'messages',
          value: {
            metadata: { phone_number_id: 'phone-number-1' },
            contacts: [{ wa_id: '50255550000', profile: { name: 'Cliente' } }],
            messages: [{
              id: 'wamid.customer.1', from: '50255550000', timestamp: '1796400000', type: 'text',
              text: { body: 'Hola' },
            }],
          },
        },
        {
          field: 'smb_message_echoes',
          value: {
            metadata: { phone_number_id: 'phone-number-1' },
            message_echoes: [{
              id: 'wamid.echo.1', to: '50255550000', timestamp: '1796400001', type: 'text',
              text: { body: 'Hola, ¿en qué te ayudo?' },
            }],
          },
        },
      ],
    }],
  };
}

test('verifies only Meta subscription requests with the configured token and a challenge', () => {
  const service = createWebhookService({ verifyToken, appSecret, handleEvent: async () => undefined });

  assert.deepEqual(service.verify('subscribe', verifyToken, 'challenge-123'), {
    kind: 'verified', challenge: 'challenge-123',
  });
  assert.deepEqual(service.verify('subscribe', 'wrong-token', 'challenge-123'), { kind: 'forbidden' });
  assert.deepEqual(service.verify('unsubscribe', verifyToken, 'challenge-123'), { kind: 'forbidden' });
  assert.deepEqual(service.verify('subscribe', verifyToken, ''), { kind: 'invalid-challenge' });
});

test('accepts a valid signature and preserves customer messages and SMB echoes as distinct origins', async () => {
  const received: ConversationEvent[] = [];
  const service = createWebhookService({
    verifyToken, appSecret,
    handleEvent: async (event) => { received.push(event); },
  });
  const { body, signature } = signedBody(webhookPayload());

  assert.equal(await service.receive(body, signature), 'accepted');
  assert.equal(received.length, 2);
  assert.deepEqual(received.map((event) => event.kind), ['message', 'message']);
  assert.deepEqual(received.map((event) => event.kind === 'message' ? event.message.origin : null), [
    'CUSTOMER', 'WHATSAPP_BUSINESS_APP',
  ]);
  assert.equal(received[0]?.kind === 'message' ? received[0].message.profileName : null, 'Cliente');
  assert.equal(received[1]?.kind === 'message' ? received[1].message.peerPhone : null, '50255550000');
});

test('rejects invalid signatures before parsing or dispatching events', async () => {
  let handled = false;
  const service = createWebhookService({ verifyToken, appSecret, handleEvent: async () => { handled = true; } });
  const body = Buffer.from(JSON.stringify(webhookPayload()));

  assert.equal(await service.receive(body, 'sha256=not-a-signature'), 'invalid-signature');
  assert.equal(await service.receive(body, `sha256=${'0'.repeat(64)}`), 'invalid-signature');
  assert.equal(handled, false);
});

test('rejects malformed JSON and invalid Meta payloads after signature verification', async () => {
  const service = createWebhookService({ verifyToken, appSecret, handleEvent: async () => undefined });
  const malformedJson = Buffer.from('{');
  const badJsonSignature = `sha256=${createHmac('sha256', appSecret).update(malformedJson).digest('hex')}`;
  const invalidPayload = signedBody({ object: 'not-whatsapp', entry: [] });

  assert.equal(await service.receive(malformedJson, badJsonSignature), 'invalid-payload');
  assert.equal(await service.receive(invalidPayload.body, invalidPayload.signature), 'invalid-payload');
});
