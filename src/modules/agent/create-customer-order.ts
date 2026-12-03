import { randomBytes } from 'node:crypto';
import type { PrismaClient, Prisma } from '../../generated/prisma/client.ts';
import type { ConversationIdentity } from '../conversations/conversation-reader.ts';
import { conversationKey, lockConversation, resolveConversationIdentity } from '../conversations/conversation-scope.ts';
import type { ClaimedAgentJob } from './prisma-agent-queue.ts';
import { defaultAgentMenu, type AgentMenuProduct } from './agent-menu.ts';

export type OrderItemInput = {
  product_code: string;
  quantity: number;
  cake_options: null | {
    bread: 'vanilla' | 'chocolate';
    theme: boolean;
    edible_photo: boolean;
    syrup: 'none' | 'three_milks' | 'coffee' | 'strawberry' | 'peach' | 'regular_milk';
    filling: 'none' | 'strawberry' | 'peach' | 'dulce_de_leche' | 'jam';
    writing: string | null;
  };
  notes: string | null;
};

export type CreateOrderInput = {
  customer_name: string;
  requested_at: string;
  fulfillment: 'pickup' | 'delivery';
  delivery_address: string | null;
  customer_notes: string | null;
  items: OrderItemInput[];
};

type PricedItem = {
  productCode: string;
  name: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  options: Prisma.InputJsonObject;
};

type OrderOutcome =
  | { status: 'placed' | 'pending_payment'; reference: string; total: number; payment_status: string }
  | { status: 'handoff'; reason: string }
  | { status: 'invalid'; reason: string };

function productsByCode(menu: readonly AgentMenuProduct[]) {
  return new Map(menu.map((product) => [product.code, product]));
}

const syrupNames: Record<NonNullable<OrderItemInput['cake_options']>['syrup'], string> = {
  none: 'sin almíbar especificado',
  three_milks: 'tres leches',
  coffee: 'café',
  strawberry: 'fresa',
  peach: 'melocotón',
  regular_milk: 'leche normal',
};
const fillingNames: Record<NonNullable<OrderItemInput['cake_options']>['filling'], string> = {
  none: 'sin relleno especificado',
  strawberry: 'fresa',
  peach: 'melocotón',
  dulce_de_leche: 'dulce de leche',
  jam: 'mermelada',
};

function priceItems(items: OrderItemInput[], products: ReadonlyMap<string, AgentMenuProduct>): PricedItem[] | undefined {
  if (items.length < 1 || items.length > 20) return;
  const priced: PricedItem[] = [];
  for (const item of items) {
    if (!item || typeof item !== 'object' || Array.isArray(item) || typeof item.product_code !== 'string') return;
    const product = products.get(item.product_code);
    if (!product?.enabled || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 50) return;
    if (item.notes !== null && (typeof item.notes !== 'string' || item.notes.length > 1_000)) return;
    const hasCakeOptions = typeof item.cake_options === 'object' && item.cake_options !== null && !Array.isArray(item.cake_options);
    if ((product.kind === 'cake') !== hasCakeOptions || (product.kind !== 'cake' && item.cake_options !== null)) return;

    let unitPrice = product.price;
    const options: Prisma.InputJsonObject = { notes: item.notes };
    let name = product.name;
    if (product.kind === 'cake' && item.cake_options) {
      const cake = item.cake_options;
      if (
        !['vanilla', 'chocolate'].includes(cake.bread)
        || typeof cake.theme !== 'boolean'
        || typeof cake.edible_photo !== 'boolean'
        || !['none', 'three_milks', 'coffee', 'strawberry', 'peach', 'regular_milk'].includes(cake.syrup)
        || !['none', 'strawberry', 'peach', 'dulce_de_leche', 'jam'].includes(cake.filling)
        || (cake.writing !== null && (typeof cake.writing !== 'string' || cake.writing.length > 160))
      ) return;
      if (!product.chocolateBreadAllowed && cake.bread === 'chocolate') {
        return;
      }
      if (cake.bread === 'chocolate') unitPrice += 10;
      if (cake.theme) unitPrice += 30;
      if (cake.edible_photo) unitPrice += 30;
      name += `; pan ${cake.bread === 'vanilla' ? 'vainilla' : 'chocolate'}`;
      if (cake.theme) name += '; temática';
      if (cake.edible_photo) name += '; fotografía comestible';
      if (cake.syrup !== 'none') name += `; almíbar de ${syrupNames[cake.syrup]}`;
      if (cake.filling !== 'none') name += `; relleno de ${fillingNames[cake.filling]}`;
      if (cake.writing) name += `; texto: ${cake.writing}`;
      Object.assign(options, {
        bread: cake.bread,
        theme: cake.theme,
        ediblePhoto: cake.edible_photo,
        syrup: cake.syrup,
        filling: cake.filling,
        writing: cake.writing,
      });
    }
    const lineTotal = unitPrice * item.quantity;
    priced.push({ productCode: item.product_code, name, quantity: item.quantity, unitPrice, lineTotal, options });
  }
  return priced;
}

function needsHuman(items: PricedItem[], request: CreateOrderInput, requestedAt: Date, products: ReadonlyMap<string, AgentMenuProduct>): string | undefined {
  if (request.fulfillment === 'delivery') return 'delivery_unavailable';
  if (!Number.isFinite(requestedAt.getTime())) return 'invalid_delivery_time';
  const localTime = request.requested_at.slice(11, 16);
  if (localTime < '08:30' || localTime > '19:00') return 'outside_business_hours';

  const includesCake = items.some((item) => products.get(item.productCode)?.kind === 'cake');
  const includesPhoto = items.some((item) => item.options.ediblePhoto === true);
  const hasUnverifiedInstantStock = items.some((item) => products.get(item.productCode)?.kind === 'regular');
  const leadTime = requestedAt.getTime() - Date.now();
  if (leadTime < -15 * 60 * 1_000) return 'requested_time_has_passed';

  // Staff check very urgent cakes because they may have a ready-made one in the shop.
  if (includesCake && leadTime < 4 * 60 * 60 * 1_000) return 'cake_needs_availability_check';
  if (includesPhoto && leadTime < 48 * 60 * 60 * 1_000) return 'edible_photo_needs_two_days';
  if (leadTime < 4 * 60 * 60 * 1_000 && hasUnverifiedInstantStock) return 'item_needs_availability_check';
  return undefined;
}

function orderReference() {
  return `MDT-${randomBytes(4).toString('hex').toUpperCase()}`;
}

export function createCustomerOrder(db: PrismaClient) {
  return async (job: ClaimedAgentJob, input: CreateOrderInput, menu: readonly AgentMenuProduct[] = defaultAgentMenu): Promise<OrderOutcome> => {
    const identity = resolveConversationIdentity(job.message);
    if (!identity) return { status: 'invalid', reason: 'No se pudo identificar esta conversación.' };
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      return { status: 'invalid', reason: 'Los datos del pedido no son válidos.' };
    }
    if (typeof input.customer_name !== 'string' || !input.customer_name.trim() || input.customer_name.trim().length > 160) {
      return { status: 'invalid', reason: 'Falta el nombre del cliente.' };
    }
    if (typeof input.requested_at !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?-06:00$/.test(input.requested_at)) {
      return { status: 'invalid', reason: 'La fecha debe incluir hora local de Guatemala.' };
    }
    if (!['pickup', 'delivery'].includes(input.fulfillment) || !Array.isArray(input.items)) {
      return { status: 'invalid', reason: 'El pedido no contiene productos o entrega válidos.' };
    }

    const products = productsByCode(menu);
    const items = priceItems(input.items, products);
    if (!items) {
      return createHandoff(db, job, identity, 'UNSUPPORTED_PRODUCT', input as unknown as Prisma.InputJsonObject, 'producto_o_precio_requiere_revision');
    }
    let requestedAt = new Date(input.requested_at);
    if (!Number.isFinite(requestedAt.getTime()) || new Date(requestedAt.getTime() - 6 * 60 * 60 * 1_000).toISOString().slice(0, 16) !== input.requested_at.slice(0, 16)) {
      return { status: 'invalid', reason: 'La fecha indicada no es válida.' };
    }
    const onlyOnDemandItems = items.every((item) => products.get(item.productCode)?.kind === 'instant');
    if (onlyOnDemandItems && requestedAt.getTime() < Date.now() && requestedAt.getTime() >= Date.now() - 15 * 60 * 1_000) {
      requestedAt = new Date();
    }
    const handoffReason = needsHuman(items, input, requestedAt, products);
    if (handoffReason) {
      return createHandoff(db, job, identity, 'URGENT_ORDER', input as unknown as Prisma.InputJsonObject, handoffReason);
    }

    const subtotal = items.reduce((total, item) => total + item.lineTotal, 0);
    if (!Number.isSafeInteger(subtotal) || subtotal <= 0 || subtotal > 1_000_000) {
      return { status: 'invalid', reason: 'El total del pedido está fuera del límite permitido.' };
    }
    const paymentStatus = subtotal > 300 ? 'PENDING' as const : 'OPTIONAL' as const;
    const status = subtotal > 300 ? 'PENDING_PAYMENT' as const : 'PLACED' as const;
    const threadKey = conversationKey(identity);
    const reference = orderReference();

    const existing = await db.customerOrder.findUnique({
      where: { sourceWamid: job.message.id },
      select: { reference: true, total: true, status: true, paymentStatus: true },
    });
    if (existing) {
      return {
        status: existing.status === 'PENDING_PAYMENT' ? 'pending_payment' : 'placed',
        reference: existing.reference,
        total: existing.total,
        payment_status: existing.paymentStatus,
      };
    }

    try {
      await db.customerOrder.create({
        data: {
          reference,
          sourceWamid: job.message.id,
          accountId: identity.accountId,
          phoneNumberId: identity.phoneNumberId,
          threadKey,
          peerPhone: job.message.peerPhone,
          peerUserId: identity.peer.kind === 'bsuid' ? identity.peer.value : null,
          customerName: input.customer_name.trim(),
          status,
          paymentStatus,
          requestedAt,
          fulfillment: 'PICKUP',
          subtotal,
          total: subtotal,
          customerNotes: typeof input.customer_notes === 'string' ? input.customer_notes.trim().slice(0, 2_000) || null : null,
          items: { create: items },
        },
      });
    } catch (error) {
      // A retried job can race with its first attempt; the unique webhook ID keeps it idempotent.
      const duplicate = await db.customerOrder.findUnique({
        where: { sourceWamid: job.message.id },
        select: { reference: true, total: true, status: true, paymentStatus: true },
      });
      if (!duplicate) throw error;
      return {
        status: duplicate.status === 'PENDING_PAYMENT' ? 'pending_payment' : 'placed',
        reference: duplicate.reference,
        total: duplicate.total,
        payment_status: duplicate.paymentStatus,
      };
    }

    console.info('Customer order registered', { reference, status, total: subtotal, sourceWamid: job.message.id });
    return { status: status === 'PENDING_PAYMENT' ? 'pending_payment' : 'placed', reference, total: subtotal, payment_status: paymentStatus };
  };
}

async function createHandoff(
  db: PrismaClient,
  job: ClaimedAgentJob,
  identity: ConversationIdentity,
  reason: 'URGENT_ORDER' | 'UNSUPPORTED_PRODUCT',
  details: Prisma.InputJsonObject,
  outcomeReason: string,
): Promise<OrderOutcome> {
  await recordAgentHandoff(db, job, identity, reason, { ...details, outcomeReason });
  return { status: 'handoff', reason: outcomeReason };
}

export async function recordAgentHandoff(
  db: PrismaClient,
  job: ClaimedAgentJob,
  identity: ConversationIdentity,
  reason: 'URGENT_ORDER' | 'UNSUPPORTED_PRODUCT' | 'OPERATOR_REQUESTED' | 'BUSINESS_REVIEW',
  details: Prisma.InputJsonObject,
) {
  await db.$transaction(async (tx) => {
    const threadKey = await lockConversation(tx, identity);
    await tx.agentHandoffRequest.upsert({
      where: { sourceWamid: job.message.id },
      create: {
        sourceWamid: job.message.id,
        threadKey,
        accountId: identity.accountId,
        phoneNumberId: identity.phoneNumberId,
        peerPhone: job.message.peerPhone,
        peerUserId: identity.peer.kind === 'bsuid' ? identity.peer.value : null,
        reason,
        details,
      },
      update: {},
    });
  }, { isolationLevel: 'ReadCommitted' });
}
