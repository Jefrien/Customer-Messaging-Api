import type { Prisma, PrismaClient } from '../../generated/prisma/client.ts';
import type { ConversationIdentity } from '../conversations/conversation-reader.ts';
import { conversationFilter, conversationKey, lockConversation } from '../conversations/conversation-scope.ts';

export interface ConversationAgentControl {
  pausedAt: Date | null;
  resumedAt: Date | null;
  permanentlyDisabledAt?: Date | null;
  contextResetAfterRowId?: bigint | null;
  isResponding?: boolean;
}

export function isAgentJobAllowed(control: ConversationAgentControl | null, receivedAt: Date): boolean {
  return !control?.permanentlyDisabledAt && !control?.pausedAt && (!control?.resumedAt || receivedAt > control.resumedAt);
}

const controlFields = { pausedAt: true, resumedAt: true, permanentlyDisabledAt: true, contextResetAfterRowId: true } satisfies Prisma.AgentThreadSelect;

export function readAgentControl(db: Pick<PrismaClient, 'agentThread'>, threadKey: string) {
  return db.agentThread.findUnique({ where: { threadKey }, select: controlFields });
}

export function recordOperatorTakeover(
  tx: Prisma.TransactionClient,
  threadKey: string,
  operatorSentAt: Date | null,
  receivedAt: Date,
) {
  // A delayed echo must not undo a resume that happened after the operator sent it.
  return tx.agentThread.updateMany({
    where: {
      threadKey,
      pausedAt: null,
      OR: [{ resumedAt: null }, { resumedAt: { lt: operatorSentAt ?? receivedAt } }],
    },
    data: { pausedAt: receivedAt },
  });
}

export function createConversationAgentControl(db: PrismaClient) {
  return {
    async list(identities: readonly ConversationIdentity[]): Promise<(ConversationAgentControl | null)[]> {
      const keys = identities.map(conversationKey);
      if (keys.length === 0) return [];
      const controls = await db.agentThread.findMany({
        where: { threadKey: { in: keys } },
        select: { threadKey: true, ...controlFields },
      });
      const byKey = new Map(controls.map((control) => [control.threadKey, control]));
      return keys.map((key) => byKey.get(key) ?? null);
    },

    async get(identity: ConversationIdentity): Promise<ConversationAgentControl | undefined> {
      const message = await db.whatsAppMessage.findFirst({
        where: conversationFilter(identity),
        select: { rowId: true },
      });
      if (!message) {
        return;
      }
      const threadKey = conversationKey(identity);
      const [control, activeJob] = await Promise.all([
        readAgentControl(db, threadKey),
        db.agentJob.findFirst({
          where: {
            threadKey,
            finishedAt: null,
            leaseToken: { not: null },
            availableAt: { gt: new Date() },
          },
          select: { messageRowId: true },
        }),
      ]);
      return { ...(control ?? { pausedAt: null, resumedAt: null }), isResponding: activeJob !== null };
    },

    resume(identity: ConversationIdentity): Promise<ConversationAgentControl | undefined> {
      return db.$transaction(async (tx) => {
        const message = await tx.whatsAppMessage.findFirst({
          where: conversationFilter(identity),
          select: { rowId: true },
        });
        if (!message) {
          return;
        }

        const threadKey = await lockConversation(tx, identity);
        const control = await readAgentControl(tx, threadKey);
        if (!control?.pausedAt) {
          return control ?? { pausedAt: null, resumedAt: null };
        }

        return tx.agentThread.update({
          where: { threadKey },
          data: { pausedAt: null, resumedAt: new Date() },
          select: controlFields,
        });
      }, { isolationLevel: 'ReadCommitted' });
    },

    resetContext(identity: ConversationIdentity): Promise<ConversationAgentControl | undefined> {
      return db.$transaction(async (tx) => {
        const threadKey = await lockConversation(tx, identity);
        const pending = await tx.agentJob.findFirst({
          where: { threadKey, finishedAt: null },
          orderBy: { messageRowId: 'asc' },
          select: { messageRowId: true },
        });
        const cutoffMessage = await tx.whatsAppMessage.findFirst({
          where: {
            ...conversationFilter(identity),
            ...(pending ? { rowId: { lt: pending.messageRowId } } : {}),
          },
          orderBy: { rowId: 'desc' },
          select: { rowId: true },
        });
        if (!cutoffMessage && !pending) return;

        return tx.agentThread.update({
          where: { threadKey },
          data: { contextResetAfterRowId: cutoffMessage?.rowId ?? 0n },
          select: controlFields,
        });
      }, { isolationLevel: 'ReadCommitted' });
    },

    pause(identity: ConversationIdentity): Promise<ConversationAgentControl | undefined> {
      return db.$transaction(async (tx) => {
        const message = await tx.whatsAppMessage.findFirst({
          where: conversationFilter(identity),
          select: { rowId: true },
        });
        if (!message) return;
        const threadKey = await lockConversation(tx, identity);
        return tx.agentThread.update({
          where: { threadKey },
          data: { pausedAt: new Date() },
          select: controlFields,
        });
      }, { isolationLevel: 'ReadCommitted' });
    },

    setPermanentlyDisabled(identity: ConversationIdentity, disabled: boolean): Promise<ConversationAgentControl | undefined> {
      return db.$transaction(async (tx) => {
        const message = await tx.whatsAppMessage.findFirst({ where: conversationFilter(identity), select: { rowId: true } });
        if (!message) return;
        const threadKey = await lockConversation(tx, identity);
        return tx.agentThread.update({
          where: { threadKey },
          data: { permanentlyDisabledAt: disabled ? new Date() : null },
          select: controlFields,
        });
      }, { isolationLevel: 'ReadCommitted' });
    },
  };
}
