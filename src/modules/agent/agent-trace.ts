import type { PrismaClient, Prisma } from '../../generated/prisma/client.ts';

export type AgentTraceLevel = 'INFO' | 'WARNING' | 'ERROR';

export interface AgentTraceEntry {
  event: string;
  level: AgentTraceLevel;
  summary: string;
  details?: Record<string, unknown>;
}

export interface AgentTraceBuffer {
  add(entry: AgentTraceEntry): void;
  flush(): void;
}

const writeQueues = new WeakMap<PrismaClient, Map<string, Promise<unknown>>>();

function enqueueTraceBatch(db: PrismaClient, threadKey: string, jobId: bigint | undefined, entries: Array<AgentTraceEntry & { createdAt: Date }>) {
  const data = entries.map(({ createdAt, ...entry }) => ({
    threadKey,
    jobId,
    event: entry.event.slice(0, 64),
    level: entry.level,
    summary: entry.summary,
    details: entry.details as Prisma.InputJsonObject | undefined,
    createdAt,
  }));
  let conversations = writeQueues.get(db);
  if (!conversations) {
    conversations = new Map();
    writeQueues.set(db, conversations);
  }
  const previous = conversations.get(threadKey) ?? Promise.resolve();
  const current = previous.then(() => db.agentTraceEvent.createMany({ data })).catch((error: unknown) => {
    console.warn('Could not persist agent trace events', {
      jobId: jobId?.toString(),
      errorName: error instanceof Error ? error.name : 'UnknownError',
    });
  });
  conversations.set(threadKey, current);
  void current.finally(() => {
    if (conversations?.get(threadKey) === current) conversations.delete(threadKey);
  });
}

export function createAgentTraceBuffer(db: PrismaClient, threadKey: string, jobId?: bigint): AgentTraceBuffer {
  const entries: Array<AgentTraceEntry & { createdAt: Date }> = [];
  let flushed = false;

  return {
    add(entry) {
      entries.push({ ...entry, summary: entry.summary.slice(0, 512), createdAt: new Date() });
    },
    flush() {
      if (flushed || entries.length === 0) return;
      flushed = true;
      // Persist one compact batch without making the WhatsApp reply wait for these diagnostics.
      enqueueTraceBatch(db, threadKey, jobId, entries);
    },
  };
}

export function enqueueAgentTraceEvent(db: PrismaClient, threadKey: string, jobId: bigint, entry: AgentTraceEntry) {
  enqueueTraceBatch(db, threadKey, jobId, [{ ...entry, summary: entry.summary.slice(0, 512), createdAt: new Date() }]);
}
