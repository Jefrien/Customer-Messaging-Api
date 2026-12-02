import Fastify, { LogController } from 'fastify';
import { whatsappRoutes } from './modules/whatsapp/webhook.routes.ts';
import type { WhatsAppOptions } from './modules/whatsapp/webhook.service.ts';

export function buildApp(options: WhatsAppOptions, logger = false) {
  const app = Fastify({ logger, logController: new LogController({ disableRequestLogging: true }) });
  app.get<{ Reply: { service: string; status: 'ok' } }>('/', async () => ({
    service: 'Customer Messaging API',
    status: 'ok',
  }));
  app.register(whatsappRoutes, options);
  return app;
}
