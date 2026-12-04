import { createHash } from 'node:crypto';
import type { PrismaClient } from '../../generated/prisma/client.ts';
import type { AgentMenuProduct } from './agent-menu.ts';
import { isAgentJobAllowed, readAgentControl } from './conversation-agent-control.ts';
import type { ClaimedAgentJob } from './prisma-agent-queue.ts';
import { lockConversation, resolveConversationIdentity } from '../conversations/conversation-scope.ts';
import type { SendImage } from '../whatsapp/cloud-api.ts';

function executionAction(productCode: string) {
  return `product_image_${createHash('sha256').update(productCode).digest('hex').slice(0, 32)}`;
}

export function createProductImageSender(db: PrismaClient, sendImage: SendImage) {
  return async (job: ClaimedAgentJob, productCode: string, products: readonly AgentMenuProduct[], signal: AbortSignal) => {
    const product = products.find((item) => item.code === productCode && item.enabled);
    const imageUrl = product?.mediaUrls?.[0];
    if (!product || !imageUrl) return { status: 'unavailable' as const };
    try { if (new URL(imageUrl).protocol !== 'https:') throw new Error(); }
    catch { return { status: 'unavailable' as const }; }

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

    const caption = `Te comparto una foto de ${product.name} 😊`;
    const result = await sendImage(identity, imageUrl, caption, signal);
    if (result.kind === 'rejected') {
      await db.agentToolExecution.update({ where: { jobId_action: { jobId: job.id, action } }, data: { state: 'REJECTED', providerCode: result.providerCode } });
      return { status: 'failed' as const, reason: 'meta_rejected' as const, providerCode: result.providerCode };
    }
    if (result.kind === 'unknown') {
      await db.agentToolExecution.update({ where: { jobId_action: { jobId: job.id, action } }, data: { state: 'UNKNOWN' } });
      return { status: 'unknown' as const };
    }
    await db.agentToolExecution.update({
      where: { jobId_action: { jobId: job.id, action } },
      data: {
        state: 'ACCEPTED', providerWamid: result.wamid,
        outgoing: { create: {
          accountId: identity.accountId, phoneNumberId: identity.phoneNumberId, wamid: result.wamid,
          origin: 'CLOUD_API', type: 'image', peerPhone: job.message.peerPhone,
          peerUserId: identity.peer.kind === 'bsuid' ? identity.peer.value : null,
          peerParentUserId: job.message.peerParentUserId, sentAt: new Date(),
          payload: { id: result.wamid, type: 'image', image: { link: imageUrl, caption }, agent_action: 'send_product_image', product_code: product.code },
        } },
      },
    });
    return { status: 'sent' as const, product: product.name };
  };
}
