import { createHash } from 'node:crypto';
import type { PrismaClient } from '../../generated/prisma/client.ts';
import type { AgentMenuProduct } from './agent-menu.ts';
import { isAgentJobAllowed, readAgentControl } from './conversation-agent-control.ts';
import type { ClaimedAgentJob } from './prisma-agent-queue.ts';
import { lockConversation, resolveConversationIdentity } from '../conversations/conversation-scope.ts';
import type { SendCatalogProduct } from '../whatsapp/cloud-api.ts';

function executionAction(productCode: string) {
  return `meta_product_${createHash('sha256').update(productCode).digest('hex').slice(0, 32)}`;
}

export function createMetaCatalogProductSender(db: PrismaClient, sendProduct: SendCatalogProduct, catalogId: string) {
  return async (job: ClaimedAgentJob, productCode: string, products: readonly AgentMenuProduct[], signal: AbortSignal) => {
    const product = products.find((item) => item.code === productCode && item.enabled && item.metaProductRetailerId);
    if (!product?.metaProductRetailerId) {
      const configured = products.find((item) => item.code === productCode);
      console.warn('Meta catalog product was not mapped in the CRM configuration', {
        jobId: String(job.id), productCode, existsInMenu: Boolean(configured), enabled: configured?.enabled ?? false,
        hasMetaRetailerId: Boolean(configured?.metaProductRetailerId),
      });
      return { status: 'unavailable' as const };
    }
    const identity = resolveConversationIdentity(job.message);
    if (!identity) return { status: 'failed' as const };
    const action = executionAction(product.code);
    const reservation = await db.$transaction(async (tx) => {
      const threadKey = await lockConversation(tx, identity);
      const owner = await tx.agentJob.findFirst({
        where: { messageRowId: job.id, leaseToken: job.leaseToken, availableAt: { gt: new Date() }, finishedAt: null },
        select: { message: { select: { receivedAt: true } } },
      });
      if (!owner) return 'interrupted' as const;
      const control = await readAgentControl(tx, threadKey);
      if (!isAgentJobAllowed(control, owner.message.receivedAt)) return 'operator_controlled' as const;
      const existing = await tx.agentToolExecution.findUnique({ where: { jobId_action: { jobId: job.id, action } }, select: { state: true } });
      if (existing) return existing.state === 'ACCEPTED' ? 'already_sent' as const : 'unknown' as const;
      await tx.agentToolExecution.create({ data: { jobId: job.id, action, threadKey, state: 'SENDING' } });
      return 'reserved' as const;
    }, { isolationLevel: 'ReadCommitted' });
    if (reservation !== 'reserved') return { status: reservation };

    const bodyText = `Te comparto ${product.name} 😊`;
    const result = await sendProduct(identity, catalogId, product.metaProductRetailerId, bodyText, signal);
    if (result.kind === 'rejected') {
      console.warn('Meta catalog product was rejected for a CRM product mapping', {
        jobId: String(job.id), productCode, retailerId: product.metaProductRetailerId, catalogId,
        providerCode: result.providerCode,
      });
      await db.agentToolExecution.update({ where: { jobId_action: { jobId: job.id, action } }, data: { state: 'REJECTED', providerCode: result.providerCode } });
      return { status: 'failed' as const, reason: 'meta_rejected' as const, providerCode: result.providerCode };
    }
    if (result.kind === 'unknown') {
      await db.agentToolExecution.update({ where: { jobId_action: { jobId: job.id, action } }, data: { state: 'UNKNOWN' } });
      return { status: 'unknown' as const };
    }
    const interactive = { type: 'product', body: { text: bodyText }, action: { catalog_id: catalogId, product_retailer_id: product.metaProductRetailerId } };
    await db.agentToolExecution.update({
      where: { jobId_action: { jobId: job.id, action } },
      data: { state: 'ACCEPTED', providerWamid: result.wamid, outgoing: { create: {
        accountId: identity.accountId, phoneNumberId: identity.phoneNumberId, wamid: result.wamid,
        origin: 'CLOUD_API', type: 'interactive', peerPhone: job.message.peerPhone,
        peerUserId: identity.peer.kind === 'bsuid' ? identity.peer.value : null,
        peerParentUserId: job.message.peerParentUserId, sentAt: new Date(),
        payload: { id: result.wamid, type: 'interactive', interactive, agent_action: 'send_meta_catalog_product', product_code: product.code, product_retailer_id: product.metaProductRetailerId },
      } } },
    });
    return { status: 'sent' as const, product: product.name };
  };
}
