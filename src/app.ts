import Fastify, { LogController } from 'fastify';
import { errorDetails } from './infrastructure/error-details.ts';
import { conversationRoutes } from './modules/conversations/conversations.routes.ts';
import type { ConversationRoutesOptions } from './modules/conversations/conversations.routes.ts';
import { whatsappRoutes } from './modules/whatsapp/webhook.routes.ts';
import type { WhatsAppOptions } from './modules/whatsapp/webhook.service.ts';

export function buildApp(options: WhatsAppOptions, logger = false, conversations?: ConversationRoutesOptions, corsOrigins: readonly string[] = []) {
  const app = Fastify({ logger, logController: new LogController({ disableRequestLogging: true }) });
  const allowedOrigins = new Set(corsOrigins);
  app.addHook('onRequest', async (request, reply) => {
    const origin = request.headers.origin;
    if (origin && allowedOrigins.has(origin)) {
      reply.header('Access-Control-Allow-Origin', origin);
      reply.header('Access-Control-Allow-Methods', 'GET, POST, PATCH, OPTIONS');
      reply.header('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      reply.header('Vary', 'Origin');
    }
    if (request.method === 'OPTIONS') {
      if (!origin || !allowedOrigins.has(origin)) return reply.code(403).send();
      return reply.code(204).send();
    }
  });
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof Error && 'statusCode' in error && typeof error.statusCode === 'number' &&
        error.statusCode >= 400 && error.statusCode < 500) {
      return reply.send(error);
    }

    // Log the route template only. The webhook verification token is in the query string.
    request.log.error({
      route: request.routeOptions.url,
      method: request.method,
      failure: errorDetails(error),
    }, 'HTTP request failed');
    return reply.code(500).send({ statusCode: 500, error: 'Internal Server Error', message: 'Internal Server Error' });
  });
  app.get<{ Reply: { service: string; status: 'ok' } }>('/', async () => ({
    service: 'Customer Messaging API',
    status: 'ok',
  }));
  app.register(whatsappRoutes, options);
  if (conversations) {
    app.register(conversationRoutes, conversations);
  }
  return app;
}
