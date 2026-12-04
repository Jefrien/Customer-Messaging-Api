import type { Prisma, PrismaClient } from '../../generated/prisma/client.ts';
import type { ConversationIdentity } from './conversation-reader.ts';
import { conversationKey, lockConversation } from './conversation-scope.ts';

export const pipelineStages = [
  'NEW', 'IN_PROGRESS', 'QUOTED', 'WAITING_CUSTOMER', 'ORDER_DRAFT', 'WON', 'LOST', 'PERSONAL',
] as const;
export type PipelineStage = typeof pipelineStages[number];
export const pipelineLostReasons = [
  'NO_RESPONSE', 'PRICE', 'DATE_UNAVAILABLE', 'BOUGHT_ELSEWHERE', 'NOT_INTERESTED', 'OTHER',
] as const;
export type PipelineLostReason = typeof pipelineLostReasons[number];
export type PipelineActor = 'AGENT' | 'STAFF';

export const pipelineStageLabels: Record<PipelineStage, string> = {
  NEW: 'Nuevo',
  IN_PROGRESS: 'En conversación',
  QUOTED: 'Cotización enviada',
  WAITING_CUSTOMER: 'Esperando respuesta',
  ORDER_DRAFT: 'Pedido en borrador',
  WON: 'Ganado / registrado',
  LOST: 'Perdido',
  PERSONAL: 'Personal / Familiar',
};

export const pipelineLostReasonLabels: Record<PipelineLostReason, string> = {
  NO_RESPONSE: 'Dejó de responder',
  PRICE: 'Precio',
  DATE_UNAVAILABLE: 'Fecha no disponible',
  BOUGHT_ELSEWHERE: 'Compró en otro lugar',
  NOT_INTERESTED: 'Ya no le interesa',
  OTHER: 'Otro motivo',
};

type MovePipelineInput = {
  stage: PipelineStage;
  actor: PipelineActor;
  lostReason?: PipelineLostReason | null;
  note?: string | null;
};

export async function moveConversationPipeline(
  tx: Prisma.TransactionClient,
  identity: ConversationIdentity,
  input: MovePipelineInput,
) {
  if (input.actor === 'AGENT' && input.stage === 'WON') return { status: 'forbidden' as const };
  if (input.stage === 'LOST' && !input.lostReason) return { status: 'invalid' as const };
  const threadKey = await lockConversation(tx, identity);
  const previous = await tx.conversationPipelineEntry.findUnique({ where: { threadKey } });
  const stage = input.stage;
  const lostReason = stage === 'LOST' ? input.lostReason ?? null : null;
  const note = input.note?.trim().slice(0, 500) || null;
  const previousStage = previous?.stage ?? 'NEW';
  const stageChanged = previousStage !== stage;
  const reasonChanged = (previous?.lostReason ?? null) !== lostReason;
  const changed = stageChanged || reasonChanged || note !== null;

  await tx.conversationPipelineEntry.upsert({
    where: { threadKey },
    create: {
      threadKey,
      accountId: identity.accountId,
      phoneNumberId: identity.phoneNumberId,
      peerPhone: identity.peer.kind === 'phone' ? identity.peer.value : null,
      peerUserId: identity.peer.kind === 'bsuid' ? identity.peer.value : null,
      stage,
      lostReason,
      updatedBy: input.actor,
    },
    update: { stage, lostReason, updatedBy: input.actor },
  });

  if (changed) {
    const actorLabel = input.actor === 'AGENT' ? 'El agente' : 'El equipo';
    const summary = stageChanged
      ? `${actorLabel} movió la conversación a ${pipelineStageLabels[stage]}.`
      : reasonChanged
        ? `${actorLabel} actualizó el motivo de pérdida.`
        : `${actorLabel} agregó una nota al seguimiento.`;
    const details: Prisma.InputJsonObject = {
      fromStage: previous?.stage ?? null,
      toStage: stage,
      lostReason,
      ...(note ? { note } : {}),
    };
    await tx.conversationActivity.create({
      data: { threadKey, actor: input.actor, event: 'PIPELINE_STAGE_CHANGED', summary, details },
    });
  }

  return { status: changed ? 'updated' as const : 'unchanged' as const, stage, lostReason, threadKey };
}

export function createConversationPipelineService(db: PrismaClient) {
  return {
    move(identity: ConversationIdentity, input: MovePipelineInput) {
      return db.$transaction((tx) => moveConversationPipeline(tx, identity, input), { isolationLevel: 'ReadCommitted' });
    },
    markPersonal(identity: ConversationIdentity) {
      return db.$transaction(async (tx) => {
        const result = await moveConversationPipeline(tx, identity, {
          actor: 'AGENT', stage: 'PERSONAL', note: 'Intención personal detectada; el agente quedó desactivado para este contacto.',
        });
        if (result.status === 'forbidden' || result.status === 'invalid') return result;
        await tx.agentThread.upsert({
          where: { threadKey: result.threadKey },
          create: { threadKey: result.threadKey, permanentlyDisabledAt: new Date() },
          update: { permanentlyDisabledAt: new Date() },
        });
        return result;
      }, { isolationLevel: 'ReadCommitted' });
    },
  };
}
