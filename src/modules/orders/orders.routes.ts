import type { FastifyPluginAsync } from 'fastify';
import type { PrismaClient } from '../../generated/prisma/client.ts';
import type { createStaffAuthService } from '../auth/staff-auth.ts';
import { createConversationPipelineService } from '../conversations/conversation-pipeline.ts';
import { resolveConversationIdentity } from '../conversations/conversation-scope.ts';
import { attributeRegisteredOrder } from '../campaigns/campaign-attribution.ts';

export interface OrdersRoutesOptions {
  db: PrismaClient;
  auth: ReturnType<typeof createStaffAuthService>;
}

const orderSelect = {
  id: true,
  reference: true,
  customerName: true,
  peerPhone: true,
  requestedAt: true,
  fulfillment: true,
  deliveryAddress: true,
  subtotal: true,
  total: true,
  customerNotes: true,
  status: true,
  paymentStatus: true,
  registeredAt: true,
  createdAt: true,
  items: {
    select: { id: true, name: true, quantity: true, unitPrice: true, lineTotal: true, options: true },
    orderBy: { id: 'asc' as const },
  },
} as const;

function serializeOrder<T extends { id: bigint; items: Array<{ id: bigint }> }>(order: T) {
  return {
    ...order,
    id: order.id.toString(),
    items: order.items.map((item) => ({ ...item, id: item.id.toString() })),
  };
}

function sessionToken(authorization: string | undefined) {
  return /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(authorization ?? '')?.[1];
}

export const ordersRoutes: FastifyPluginAsync<OrdersRoutesOptions> = async (app, { db, auth }) => {
  const pipeline = createConversationPipelineService(db);
  app.addHook('onRequest', async (request, reply) => {
    const token = sessionToken(request.headers.authorization);
    if (!token || !await auth.authenticate(token)) {
      return reply.header('WWW-Authenticate', 'Bearer').code(401).send({ message: 'An administrator session is required' });
    }
  });

  app.get<{ Querystring: { view?: 'pending' | 'registered' } }>(
    '/orders',
    {
      schema: {
        querystring: {
          type: 'object',
          properties: { view: { type: 'string', enum: ['pending', 'registered'] } },
          additionalProperties: false,
        },
      },
    },
    async (request) => {
      const registered = request.query.view === 'registered';
      const orders = await db.customerOrder.findMany({
        where: { registeredAt: registered ? { not: null } : null },
        orderBy: [{ registeredAt: 'desc' }, { createdAt: 'desc' }],
        take: 100,
        select: orderSelect,
      });
      return { items: orders.map(serializeOrder) };
    },
  );

  app.patch<{ Params: { id: string } }>(
    '/orders/:id/register',
    {
      schema: {
        params: {
          type: 'object',
          required: ['id'],
          properties: { id: { type: 'string', pattern: '^[1-9][0-9]{0,18}$' } },
        },
      },
    },
    async (request, reply) => {
      const id = BigInt(request.params.id);
      if (id > 9_223_372_036_854_775_807n) return reply.code(400).send({ message: 'Pedido inválido' });
      const existing = await db.customerOrder.findUnique({
        where: { id },
        select: { registeredAt: true, reference: true, total: true, createdAt: true, threadKey: true, accountId: true, phoneNumberId: true, peerPhone: true, peerUserId: true },
      });
      if (!existing) return reply.code(404).send({ message: 'Pedido no encontrado' });
      const order = await db.customerOrder.update({
        where: { id },
        data: { registeredAt: existing.registeredAt ?? new Date() },
        select: orderSelect,
      });
      if (!existing.registeredAt) {
        await attributeRegisteredOrder(db, {
          orderId: id,
          threadKey: existing.threadKey,
          revenue: existing.total,
          conversionAt: order.registeredAt ?? new Date(),
          orderReference: existing.reference,
        });
      }
      const identity = resolveConversationIdentity(existing);
      if (identity) await pipeline.move(identity, { stage: 'WON', actor: 'STAFF' });
      return serializeOrder(order);
    },
  );
};
