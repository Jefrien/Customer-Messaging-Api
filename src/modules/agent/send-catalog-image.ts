import type { PrismaClient } from '../../generated/prisma/client.ts';
import { isAgentJobAllowed, readAgentControl } from './conversation-agent-control.ts';
import type { ClaimedAgentJob } from './prisma-agent-queue.ts';
import { lockConversation, resolveConversationIdentity } from '../conversations/conversation-scope.ts';
import type { SendImage } from '../whatsapp/cloud-api.ts';

const action = 'send_catalog_image';
const repeatWindowMs = 24 * 60 * 60 * 1_000;

type Reservation =
  | { kind: 'reserved' }
  | { kind: 'already-sent'; wamid?: string }
  | { kind: 'uncertain' }
  | { kind: 'already-attempted' }
  | { kind: 'operator-control' }
  | { kind: 'lease-lost' };

export function createCatalogImageSender(db: PrismaClient, sendImage: SendImage, imageUrl: string) {
  return async (job: ClaimedAgentJob, signal: AbortSignal, repeatRequested: boolean, configuredImageUrl = imageUrl) => {
    if (!configuredImageUrl) return { status: 'failed' as const, reason: 'missing_menu_image_url' };
    try {
      if (new URL(configuredImageUrl).protocol !== 'https:') throw new Error();
    } catch {
      return { status: 'failed' as const, reason: 'invalid_menu_image_url' };
    }
    const identity = resolveConversationIdentity(job.message);
    if (!identity) return { status: 'failed' as const, reason: 'missing_recipient' };

    const reservation = await db.$transaction<Reservation>(async (tx) => {
      const threadKey = await lockConversation(tx, identity);
      const owner = await tx.agentJob.findFirst({
        where: { messageRowId: job.id, leaseToken: job.leaseToken, availableAt: { gt: new Date() }, finishedAt: null },
        select: { message: { select: { receivedAt: true } } },
      });
      if (!owner) return { kind: 'lease-lost' };

      const control = await readAgentControl(tx, threadKey);
      if (!isAgentJobAllowed(control, owner.message.receivedAt)) return { kind: 'operator-control' };

      const existing = await tx.agentToolExecution.findUnique({
        where: { jobId_action: { jobId: job.id, action } },
        select: { state: true, providerWamid: true },
      });
      if (existing) {
        if (existing.state === 'ACCEPTED') return { kind: 'already-sent', wamid: existing.providerWamid ?? undefined };
        if (existing.state === 'REJECTED' || existing.state === 'SUPPRESSED') return { kind: 'already-attempted' };
        return { kind: 'uncertain' };
      }

      if (!repeatRequested) {
        const recent = await tx.agentToolExecution.findFirst({
          where: {
            threadKey,
            action,
            state: { in: ['SENDING', 'ACCEPTED', 'UNKNOWN'] },
            createdAt: { gte: new Date(Date.now() - repeatWindowMs) },
          },
          orderBy: { createdAt: 'desc' },
          select: { state: true, providerWamid: true },
        });
        if (recent) {
          await tx.agentToolExecution.create({
            data: { jobId: job.id, action, threadKey, state: 'SUPPRESSED' },
          });
          return recent.state === 'ACCEPTED'
            ? { kind: 'already-sent', wamid: recent.providerWamid ?? undefined }
            : { kind: 'uncertain' };
        }
      }

      await tx.agentToolExecution.create({ data: { jobId: job.id, action, threadKey, state: 'SENDING' } });
      return { kind: 'reserved' };
    }, { isolationLevel: 'ReadCommitted' });

    if (reservation.kind !== 'reserved') {
      if (reservation.kind === 'already-sent') return { status: 'already_sent' as const };
      if (reservation.kind === 'uncertain') return { status: 'unknown' as const };
      if (reservation.kind === 'operator-control') return { status: 'operator_controlled' as const };
      if (reservation.kind === 'lease-lost') return { status: 'interrupted' as const };
      return { status: 'failed' as const, reason: 'already_attempted' };
    }

    signal.throwIfAborted();
    const result = await sendImage(identity, configuredImageUrl, 'Te comparto nuestro menú 😊', signal);
    if (result.kind === 'rejected') {
      await db.agentToolExecution.update({
        where: { jobId_action: { jobId: job.id, action } },
        data: { state: 'REJECTED', providerCode: result.providerCode },
      });
      return { status: 'failed' as const, reason: 'meta_rejected' };
    }
    if (result.kind === 'unknown') {
      await db.agentToolExecution.update({
        where: { jobId_action: { jobId: job.id, action } },
        data: { state: 'UNKNOWN' },
      });
      return { status: 'unknown' as const };
    }

    const { accountId, phoneNumberId, peer } = identity;
    await db.agentToolExecution.update({
      where: { jobId_action: { jobId: job.id, action } },
      data: {
        state: 'ACCEPTED',
        providerWamid: result.wamid,
        outgoing: {
          create: {
            accountId,
            phoneNumberId,
            wamid: result.wamid,
            origin: 'CLOUD_API',
            type: 'image',
            peerPhone: job.message.peerPhone,
            peerUserId: peer.kind === 'bsuid' ? peer.value : null,
            peerParentUserId: job.message.peerParentUserId,
            sentAt: new Date(),
            payload: {
              id: result.wamid,
              type: 'image',
              image: { link: configuredImageUrl, caption: 'Te comparto nuestro menú 😊' },
              agent_action: action,
            },
          },
        },
      },
    });
    return { status: 'sent' as const };
  };
}
