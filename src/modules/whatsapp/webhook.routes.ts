import type { FastifyPluginAsync } from 'fastify';
import { createWebhookController } from './webhook.controller.ts';
import type { ReceiveWebhookRoute, VerifyWebhookRoute } from './webhook.controller.ts';
import { createWebhookService } from './webhook.service.ts';
import type { WhatsAppOptions } from './webhook.service.ts';

export const whatsappRoutes: FastifyPluginAsync<WhatsAppOptions> = async (app, options) => {
  const path = '/webhooks/whatsapp';
  const controller = createWebhookController(createWebhookService(options));

  app.removeContentTypeParser('application/json');
  app.addContentTypeParser('application/json', { parseAs: 'buffer' }, (_request, body, done) => done(null, body));

  app.get<VerifyWebhookRoute>(path, { exposeHeadRoute: false }, controller.verify);
  app.post<ReceiveWebhookRoute>(path, controller.receive);
};
