import { createHmac, timingSafeEqual } from 'node:crypto';
import type { HandleConversationEvent, JsonValue } from '../conversations/conversation-event.ts';
import { parseEvents } from './webhook-payload.ts';

export interface WhatsAppOptions {
  verifyToken: string;
  appSecret: string;
  handleEvent: HandleConversationEvent;
}

type VerificationResult =
  | { kind: 'verified'; challenge: string }
  | { kind: 'forbidden' }
  | { kind: 'invalid-challenge' };

type DeliveryResult = 'accepted' | 'invalid-signature' | 'invalid-payload';

export function createWebhookService({ verifyToken, appSecret, handleEvent }: WhatsAppOptions) {
  const expectedToken = Buffer.from(verifyToken);

  return {
    verify(mode: unknown, token: unknown, challenge: unknown): VerificationResult {
      if (mode !== 'subscribe' || typeof token !== 'string') {
        return { kind: 'forbidden' };
      }

      const suppliedToken = Buffer.from(token);
      if (suppliedToken.length !== expectedToken.length || !timingSafeEqual(suppliedToken, expectedToken)) {
        return { kind: 'forbidden' };
      }

      if (typeof challenge !== 'string' || challenge.length === 0) {
        return { kind: 'invalid-challenge' };
      }

      return { kind: 'verified', challenge };
    },

    async receive(rawBody: Buffer, signature: unknown): Promise<DeliveryResult> {
      if (typeof signature !== 'string' || !/^sha256=[0-9a-f]{64}$/i.test(signature)) {
        return 'invalid-signature';
      }

      const expected = createHmac('sha256', appSecret).update(rawBody).digest();
      if (!timingSafeEqual(Buffer.from(signature.slice(7), 'hex'), expected)) {
        return 'invalid-signature';
      }

      let body: JsonValue;
      try {
        body = JSON.parse(rawBody.toString('utf8'));
      } catch {
        return 'invalid-payload';
      }

      const events = parseEvents(body);
      if (!events) {
        return 'invalid-payload';
      }

      for (const event of events) {
        await handleEvent(event);
      }

      return 'accepted';
    },
  };
}

export type WebhookService = ReturnType<typeof createWebhookService>;
