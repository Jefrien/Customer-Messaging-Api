import Fastify, { LogController } from 'fastify';
import { errorDetails } from './infrastructure/error-details.ts';
import { conversationRoutes } from './modules/conversations/conversations.routes.ts';
import type { ConversationRoutesOptions } from './modules/conversations/conversations.routes.ts';
import { whatsappRoutes } from './modules/whatsapp/webhook.routes.ts';
import type { WhatsAppOptions } from './modules/whatsapp/webhook.service.ts';
import type { PrismaClient } from './generated/prisma/client.ts';
import type { createStaffAuthService } from './modules/auth/staff-auth.ts';
import type { PushDeviceDirectory } from './modules/notifications/push-device-directory.ts';
import { ordersRoutes } from './modules/orders/orders.routes.ts';
import { notificationsRoutes } from './modules/notifications/notifications.routes.ts';
import { agentConfigurationRoutes } from './modules/agent/agent-configuration.routes.ts';
import { agentAdminRoutes } from './modules/agent/agent-admin.routes.ts';
import type { AgentConfigurationStore } from './modules/agent/agent-configuration.ts';
import { productMediaRoutes } from './modules/agent/product-media.routes.ts';
import { dashboardStatsRoutes } from './modules/analytics/dashboard-stats.routes.ts';
import { campaignsRoutes } from './modules/campaigns/campaigns.routes.ts';

export interface AdminRoutesOptions {
  db: PrismaClient;
  auth: ReturnType<typeof createStaffAuthService>;
  devices: PushDeviceDirectory;
  agentConfiguration: AgentConfigurationStore;
  productMediaDirectory?: string;
  productMediaPublicBaseUrl: string;
  metaAccessToken?: string;
  metaCatalogId?: string;
  metaWabaId?: string;
  metaPhoneNumberId?: string;
  paymentDetails?: string;
}

export function buildApp(options: WhatsAppOptions, logger = false, conversations?: ConversationRoutesOptions, corsOrigins: readonly string[] = [], admin?: AdminRoutesOptions) {
  const app = Fastify({ logger, logController: new LogController({ disableRequestLogging: true }) });
  const allowedOrigins = new Set(corsOrigins);
  app.addHook('onRequest', async (request, reply) => {
    const origin = request.headers.origin;
    if (origin && allowedOrigins.has(origin)) {
      reply.header('Access-Control-Allow-Origin', origin);
      reply.header('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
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
  if (admin) {
    app.register(dashboardStatsRoutes, { db: admin.db, auth: admin.auth });
    app.register(campaignsRoutes, { db: admin.db, auth: admin.auth, accessToken: admin.metaAccessToken, wabaId: admin.metaWabaId, phoneNumberId: admin.metaPhoneNumberId, configuration: admin.agentConfiguration });
    app.register(ordersRoutes, { db: admin.db, auth: admin.auth });
    app.register(notificationsRoutes, { devices: admin.devices, auth: admin.auth });
    app.register(agentConfigurationRoutes, { auth: admin.auth, configuration: admin.agentConfiguration, db: admin.db, metaAccessToken: admin.metaAccessToken, metaCatalogId: admin.metaCatalogId, paymentDetails: admin.paymentDetails });
    app.register(productMediaRoutes, { auth: admin.auth, directory: admin.productMediaDirectory, publicBaseUrl: admin.productMediaPublicBaseUrl });
    app.register(agentAdminRoutes, { auth: admin.auth, configuration: admin.agentConfiguration, reader: conversations?.reader });
  }
  return app;
}
