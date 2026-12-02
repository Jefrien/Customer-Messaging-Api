import type { RouteHandlerMethod, RawServerDefault, RawRequestDefaultExpression, RawReplyDefaultExpression } from 'fastify';
import type { WebhookService } from './webhook.service.ts';

export interface VerifyWebhookRoute {
  Querystring: {
    'hub.mode'?: unknown;
    'hub.verify_token'?: unknown;
    'hub.challenge'?: unknown;
  };
}

export interface ReceiveWebhookRoute {
  Body: unknown;
  Headers: { 'x-hub-signature-256'?: unknown };
}

type WebhookHandler<Route extends VerifyWebhookRoute | ReceiveWebhookRoute> = RouteHandlerMethod<
  RawServerDefault,
  RawRequestDefaultExpression,
  RawReplyDefaultExpression,
  Route
>;

export function createWebhookController(service: WebhookService) {
  const verify: WebhookHandler<VerifyWebhookRoute> = async (request, reply) => {
    const query = request.query;
    const result = service.verify(query['hub.mode'], query['hub.verify_token'], query['hub.challenge']);

    switch (result.kind) {
      case 'verified':
        return reply.type('text/plain').send(result.challenge);
      case 'forbidden':
        return reply.code(403).send();
      case 'invalid-challenge':
        return reply.code(400).send();
    }
  };

  const receive: WebhookHandler<ReceiveWebhookRoute> = async (request, reply) => {
    if (!Buffer.isBuffer(request.body)) {
      return reply.code(415).send();
    }

    switch (await service.receive(request.body, request.headers['x-hub-signature-256'])) {
      case 'accepted':
        return reply.code(200).send();
      case 'invalid-signature':
        return reply.code(401).send();
      case 'invalid-payload':
        return reply.code(400).send();
    }
  };

  return { verify, receive };
}
