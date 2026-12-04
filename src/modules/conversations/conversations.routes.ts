import { createHash, timingSafeEqual } from 'node:crypto';
import type { FastifyPluginAsync } from 'fastify';
import type { PrismaClient } from '../../generated/prisma/client.ts';
import type { createConversationAgentControl } from '../agent/conversation-agent-control.ts';
import type { ConversationAgentControl } from '../agent/conversation-agent-control.ts';
import type { createStaffAuthService } from '../auth/staff-auth.ts';
import type { WhatsAppMediaLibrary } from '../whatsapp/media-library.ts';
import { createConversationPipelineService, pipelineLostReasons, pipelineStageLabels, pipelineStages, type PipelineStage } from './conversation-pipeline.ts';
import type { createConversationSender } from './send-conversation-message.ts';
import type { ContactDirectory, ContactNames, ConversationMessage, ConversationReader } from './conversation-reader.ts';
import { conversationId, encodeOpaque, parseConversationId, parseListCursor, parseRowId } from './conversation-pagination.ts';
import { conversationKey } from './conversation-scope.ts';

export interface ConversationRoutesOptions {
  token?: string;
  auth?: ReturnType<typeof createStaffAuthService>;
  reader: ConversationReader;
  contacts?: ContactDirectory;
  media?: WhatsAppMediaLibrary;
  agentControl?: ReturnType<typeof createConversationAgentControl>;
  send?: ReturnType<typeof createConversationSender>;
  markRead?: (phoneNumberId: string, wamid: string, typing: boolean) => Promise<boolean>;
  db?: PrismaClient;
}

interface PageQuery {
  limit?: string;
  cursor?: string;
}

const querystring = {
  type: 'object',
  properties: {
    limit: { type: 'string', pattern: '^(?:[1-9]|[1-9][0-9]|100)$' },
    cursor: { type: 'string', minLength: 1, maxLength: 2048 },
  },
};

const conversationParams = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string', maxLength: 2048 } },
};

function serializeMessage<Message extends ConversationMessage>({ rowId: _rowId, ...message }: Message) {
  return message;
}

function serializeAgentControl(control: ConversationAgentControl) {
  return {
    status: control.permanentlyDisabledAt ? 'disabled' : control.pausedAt ? 'paused' : 'enabled',
    pausedAt: control.pausedAt,
    resumedAt: control.resumedAt,
    permanentlyDisabledAt: control.permanentlyDisabledAt ?? null,
    contextResetAfterRowId: control.contextResetAfterRowId?.toString() ?? null,
    isResponding: control.isResponding ?? false,
  };
}

function contactDisplayName(names: ContactNames | undefined, fallback: string | null) {
  return names?.customName || names?.metaName || fallback || 'Contacto';
}

function digest(value: string) {
  return createHash('sha256').update(value).digest();
}

export const conversationRoutes: FastifyPluginAsync<ConversationRoutesOptions> = async (app, { token, auth, reader, contacts, media, send, markRead, agentControl, db }) => {
  const expected = token ? digest(token) : undefined;
  const failedLogins = new Map<string, { count: number; resetAt: number }>();
  const pipeline = db ? createConversationPipelineService(db) : undefined;

  app.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (request.routeOptions.url === '/auth/login') return;
    if (!expected && !auth) {
      return reply.code(503).send({ message: 'Conversation access is not configured' });
    }

    const match = /^Bearer ([^\s,]+)$/i.exec(request.headers.authorization ?? '');
    const legacyTokenMatches = Boolean(match && expected && timingSafeEqual(digest(match[1]), expected));
    const staffUser = !legacyTokenMatches && match && auth ? await auth.authenticate(match[1]) : undefined;
    if (!legacyTokenMatches && !staffUser) {
      return reply.header('WWW-Authenticate', 'Bearer').code(401).send({ message: 'Unauthorized' });
    }
  });

  app.post<{ Body: { email: string; password: string } }>(
    '/auth/login',
    {
      async preValidation(request, reply) {
        if (typeof request.body?.email !== 'string' || typeof request.body?.password !== 'string') {
          return reply.code(400).send({ message: 'Email and password are required' });
        }
      },
      schema: {
        body: {
          type: 'object',
          required: ['email', 'password'],
          properties: {
            email: { type: 'string', minLength: 3, maxLength: 254 },
            password: { type: 'string', minLength: 1, maxLength: 128 },
          },
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      if (!auth) return reply.code(503).send({ message: 'Staff login is not configured' });
      const now = Date.now();
      if (failedLogins.size > 512) {
        for (const [ip, value] of failedLogins) {
          if (value.resetAt <= now) failedLogins.delete(ip);
        }
      }
      const bucket = failedLogins.get(request.ip);
      if (bucket && bucket.resetAt > now && bucket.count >= 5) {
        reply.header('Retry-After', Math.ceil((bucket.resetAt - now) / 1_000));
        return reply.code(429).send({ message: 'Too many login attempts' });
      }

      const session = await auth.login(request.body.email, request.body.password);
      if (!session) {
        const current = bucket && bucket.resetAt > now ? bucket : { count: 0, resetAt: now + 60_000 };
        current.count += 1;
        failedLogins.set(request.ip, current);
        return reply.header('WWW-Authenticate', 'Bearer').code(401).send({ message: 'Invalid email or password' });
      }

      failedLogins.delete(request.ip);
      return session;
    },
  );

  app.get('/auth/me', async (request, reply) => {
    const match = /^Bearer ([^\s,]+)$/i.exec(request.headers.authorization ?? '');
    const user = match && auth ? await auth.authenticate(match[1]) : undefined;
    if (!user) return reply.code(401).send({ message: 'A staff session is required' });
    return user;
  });

  app.post('/auth/logout', async (request, reply) => {
    const match = /^Bearer ([^\s,]+)$/i.exec(request.headers.authorization ?? '');
    if (!match || !auth || !await auth.authenticate(match[1])) {
      return reply.code(401).send({ message: 'A staff session is required' });
    }
    await auth.logout(match[1]);
    return reply.code(204).send();
  });

  app.get<{ Querystring: PageQuery }>('/conversations', { schema: { querystring } }, async (request, reply) => {
    const { cursor, limit = '20' } = request.query;
    const page = cursor === undefined ? undefined : parseListCursor(cursor);
    if (cursor !== undefined && !page) {
      return reply.code(400).send({ message: 'Invalid conversation cursor' });
    }

    const size = Number(limit);
    const snapshot = page?.snapshot ?? await reader.latestRowId();
    const rows = await reader.list({ snapshot, before: page?.before, limit: size + 1 });
    const items = rows.slice(0, size);
    const [agentStates, contactNames, readStates] = await Promise.all([
      agentControl ? agentControl.list(items.map((item) => item.identity)) : [],
      contacts ? contacts.getMany(items.map((item) => item.identity)) : new Map<string, ContactNames>(),
      reader.readStates(items.map((item) => item.identity)),
    ]);
    const pipelineEntries = db && items.length > 0
      ? await db.conversationPipelineEntry.findMany({ where: { threadKey: { in: items.map((item) => conversationKey(item.identity)) } } })
      : [];
    const pipelineByThread = new Map(pipelineEntries.map((item) => [item.threadKey, item]));
    return {
      items: items.map(({ identity, latestMessage, latestIncomingRowId, ...peer }, index) => {
        const names = contactNames.get(conversationKey(identity));
        return {
          id: conversationId(identity),
          accountId: identity.accountId,
          phoneNumberId: identity.phoneNumberId,
          ...peer,
          metaName: names?.metaName ?? null,
          customName: names?.customName ?? null,
          displayName: contactDisplayName(names, peer.peerPhone || peer.peerUserId),
          unread: latestIncomingRowId !== null && latestIncomingRowId > (readStates.get(conversationKey(identity)) ?? 0n),
          latestMessage: serializeMessage(latestMessage),
          agentStatus: agentControl ? serializeAgentControl(agentStates[index] ?? { pausedAt: null, resumedAt: null }) : null,
          pipelineStage: pipelineByThread.get(conversationKey(identity))?.stage ?? 'NEW',
        };
      }),
      nextCursor: rows.length > size
        ? encodeOpaque([String(snapshot), String(items[size - 1].latestMessage.rowId)])
        : null,
    };
  });

  app.get('/pipeline', async (request, reply) => {
    if (!db) return reply.code(503).send({ message: 'Conversation pipeline is not configured' });
    const snapshot = await reader.latestRowId();
    const rows = await reader.list({ snapshot, limit: 501 });
    const items = rows.slice(0, 500);
    const threadKeys = items.map((item) => conversationKey(item.identity));
    const [entries, names] = await Promise.all([
      db.conversationPipelineEntry.findMany({ where: { threadKey: { in: threadKeys } } }),
      contacts ? contacts.getMany(items.map((item) => item.identity)) : new Map<string, ContactNames>(),
    ]);
    const [agentStates, readStates] = await Promise.all([
      agentControl ? agentControl.list(items.map((item) => item.identity)) : [],
      reader.readStates(items.map((item) => item.identity)),
    ]);
    const pipelineByThread = new Map(entries.map((item) => [item.threadKey, item]));
    return {
      items: items.map(({ identity, peerPhone, peerUserId, latestMessage, latestIncomingRowId }, index) => {
        const threadKey = conversationKey(identity);
        const entry = pipelineByThread.get(threadKey);
        const contact = names.get(threadKey);
        return {
          id: conversationId(identity),
          accountId: identity.accountId,
          phoneNumberId: identity.phoneNumberId,
          metaName: contact?.metaName ?? null,
          customName: contact?.customName ?? null,
          displayName: contact?.customName || contact?.metaName || peerPhone || peerUserId || 'Contacto',
          peerPhone,
          peerUserId,
          unread: latestIncomingRowId !== null && latestIncomingRowId > (readStates.get(threadKey) ?? 0n),
          latestMessage: serializeMessage(latestMessage),
          agentStatus: agentControl ? serializeAgentControl(agentStates[index] ?? { pausedAt: null, resumedAt: null }) : null,
          stage: entry?.stage ?? 'NEW',
          pipelineStage: entry?.stage ?? 'NEW',
          lostReason: entry?.lostReason ?? null,
          lastActivityAt: latestMessage.sentAt ?? latestMessage.receivedAt,
          updatedAt: entry?.updatedAt ?? latestMessage.receivedAt,
        };
      }),
      hasMore: rows.length > 500,
    };
  });

  app.patch<{ Params: { id: string }; Body: { stage: PipelineStage; lostReason: string | null; note: string | null } }>(
    '/conversations/:id/pipeline',
    {
      schema: {
        params: conversationParams,
        body: {
          type: 'object',
          required: ['stage', 'lostReason', 'note'],
          properties: {
            stage: { type: 'string', enum: pipelineStages },
            lostReason: { anyOf: [{ type: 'string', enum: pipelineLostReasons }, { type: 'null' }] },
            note: { anyOf: [{ type: 'string', maxLength: 500 }, { type: 'null' }] },
          },
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      if (!pipeline) return reply.code(503).send({ message: 'Conversation pipeline is not configured' });
      const identity = parseConversationId(request.params.id);
      if (!identity || !await reader.exists(identity)) return reply.code(404).send({ message: 'Conversation not found' });
      if (request.body.stage === 'LOST' && !request.body.lostReason) {
        return reply.code(400).send({ message: 'Elige un motivo para marcar la oportunidad como perdida' });
      }
      const result = await pipeline.move(identity, {
        actor: 'STAFF', stage: request.body.stage,
        lostReason: request.body.lostReason as typeof pipelineLostReasons[number] | null,
        note: request.body.note,
      });
      if (request.body.stage === 'PERSONAL' && agentControl) {
        await agentControl.setPermanentlyDisabled(identity, true);
      }
      return { ...result, stageLabel: pipelineStageLabels[request.body.stage] };
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/conversations/:id/pipeline',
    { schema: { params: conversationParams } },
    async (request, reply) => {
      if (!db) return reply.code(503).send({ message: 'Conversation pipeline is not configured' });
      const identity = parseConversationId(request.params.id);
      if (!identity || !await reader.exists(identity)) return reply.code(404).send({ message: 'Conversation not found' });
      const threadKey = conversationKey(identity);
      const entry = await db.conversationPipelineEntry.findUnique({ where: { threadKey }, select: { stage: true } });
      if (!entry) return reply.code(404).send({ message: 'Pipeline opportunity not found' });
      await db.$transaction(async (tx) => {
        await tx.conversationPipelineEntry.delete({ where: { threadKey } });
        await tx.conversationActivity.create({
          data: {
            threadKey, actor: 'STAFF', event: 'PIPELINE_ENTRY_REMOVED',
            summary: 'El equipo quitó esta oportunidad del pipeline. La conversación y sus mensajes se conservaron.',
            details: { previousStage: entry.stage },
          },
        });
      });
      return reply.code(204).send();
    },
  );

  app.get<{ Params: { id: string }; Querystring: { limit?: string; before?: string } }>(
    '/conversations/:id/activities',
    {
      schema: {
        params: conversationParams,
        querystring: {
          type: 'object', properties: {
            limit: { type: 'string', pattern: '^(?:[1-9]|[1-9][0-9]|100)$' },
            before: { type: 'string', pattern: '^\\d{1,20}$' },
          }, additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      if (!db) return reply.code(503).send({ message: 'Conversation activity is not configured' });
      const identity = parseConversationId(request.params.id);
      if (!identity || !await reader.exists(identity)) return reply.code(404).send({ message: 'Conversation not found' });
      const before = request.query.before ? BigInt(request.query.before) : undefined;
      const size = Number(request.query.limit ?? '100');
      const rows = await db.conversationActivity.findMany({
        where: { threadKey: conversationKey(identity), ...(before === undefined ? {} : { id: { lt: before } }) },
        orderBy: { id: 'desc' }, take: size + 1,
        select: { id: true, actor: true, event: true, summary: true, details: true, createdAt: true },
      });
      const items = rows.slice(0, size).reverse();
      return {
        items: items.map((item) => ({ ...item, id: item.id.toString() })),
        nextCursor: rows.length > size ? items[0]?.id.toString() ?? null : null,
      };
    },
  );

  app.patch<{ Params: { id: string }; Body: { name: string | null } }>(
    '/conversations/:id/contact',
    {
      schema: {
        params: conversationParams,
        body: {
          type: 'object',
          required: ['name'],
          properties: { name: { anyOf: [{ type: 'string', minLength: 1, maxLength: 160 }, { type: 'null' }] } },
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      if (!contacts) return reply.code(503).send({ message: 'Contact names are not configured' });
      const identity = parseConversationId(request.params.id);
      if (!identity || !await reader.exists(identity)) {
        return reply.code(404).send({ message: 'Conversation not found' });
      }
      const name = typeof request.body.name === 'string' ? request.body.name.trim() : null;
      if (typeof request.body.name === 'string' && !name) {
        return reply.code(400).send({ message: 'Name cannot be blank; use null to clear the custom name' });
      }
      const names = await contacts.setCustomName(identity, name);
      const peer = await reader.recipientDetails(identity);
      return {
        ...names,
        displayName: contactDisplayName(names, peer?.peerPhone || identity.peer.value),
      };
    },
  );

  app.get<{ Params: { id: string }; Querystring: PageQuery }>(
    '/conversations/:id/messages',
    {
      schema: {
        querystring,
        params: conversationParams,
      },
    },
    async (request, reply) => {
      const identity = parseConversationId(request.params.id);
      if (!identity) {
        return reply.code(404).send({ message: 'Conversation not found' });
      }

      const { cursor, limit = '20' } = request.query;
      const before = cursor === undefined ? undefined : parseRowId(cursor);
      if (cursor !== undefined && before === undefined) {
        return reply.code(400).send({ message: 'Invalid message cursor' });
      }

      const size = Number(limit);
      const rows = await reader.messages(identity, before, size + 1);
      if (rows.length === 0 && (before === undefined || !await reader.exists(identity))) {
        return reply.code(404).send({ message: 'Conversation not found' });
      }

      const items = rows.slice(0, size);
      return {
        items: items.map(serializeMessage),
        nextCursor: rows.length > size ? String(items[size - 1].rowId) : null,
      };
    },
  );

  app.get<{ Params: { id: string }; Querystring: { limit?: string; before?: string } }>(
    '/conversations/:id/agent/trace',
    {
      schema: {
        params: conversationParams,
        querystring: {
          type: 'object',
          properties: {
            limit: { type: 'string', pattern: '^(?:[1-9]|[1-9][0-9]|100)$' },
            before: { type: 'string', pattern: '^\\d{1,20}$' },
          },
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      if (!db) return reply.code(503).send({ message: 'Agent trace is not configured' });
      const identity = parseConversationId(request.params.id);
      if (!identity || !await reader.exists(identity)) return reply.code(404).send({ message: 'Conversation not found' });

      const before = request.query.before ? BigInt(request.query.before) : undefined;
      const size = Number(request.query.limit ?? '50');
      const rows = await db.agentTraceEvent.findMany({
        where: { threadKey: conversationKey(identity), ...(before === undefined ? {} : { id: { lt: before } }) },
        orderBy: { id: 'desc' },
        take: size + 1,
        select: { id: true, jobId: true, event: true, level: true, summary: true, details: true, createdAt: true },
      });
      const items = rows.slice(0, size).reverse();
      return {
        items: items.map((item) => ({ ...item, id: item.id.toString(), jobId: item.jobId?.toString() ?? null })),
        nextCursor: rows.length > size ? items[0]?.id ?? null : null,
      };
    },
  );

  app.get<{ Params: { id: string; wamid: string } }>(
    '/conversations/:id/messages/:wamid/media',
    {
      schema: {
        params: {
          type: 'object',
          required: ['id', 'wamid'],
          properties: {
            id: { type: 'string', maxLength: 2048 },
            wamid: { type: 'string', pattern: '^wamid\\.\\S+$', maxLength: 512 },
          },
        },
      },
    },
    async (request, reply) => {
      if (!media) return reply.code(503).send({ message: 'WhatsApp media is not configured' });
      const identity = parseConversationId(request.params.id);
      if (!identity) return reply.code(404).send({ message: 'Media not found' });
      const message = await reader.mediaMessage(identity, request.params.wamid);
      if (!message || (message.type !== 'image' && message.type !== 'audio')) {
        return reply.code(404).send({ message: 'Media not found' });
      }

      const payload = message.payload;
      const mediaObject = typeof payload === 'object' && payload !== null && !Array.isArray(payload)
        ? payload[message.type]
        : undefined;
      const mediaId = typeof mediaObject === 'object' && mediaObject !== null && !Array.isArray(mediaObject)
        ? mediaObject.id
        : undefined;
      if (typeof mediaId !== 'string') return reply.code(404).send({ message: 'Media is not available for this message' });

      const stored = await media.get(identity, mediaId, message.type);
      if (!stored) {
        request.log.warn({ conversationId: request.params.id, wamid: request.params.wamid, type: message.type }, 'WhatsApp media download failed');
        return reply.code(502).send({ message: 'WhatsApp media could not be downloaded' });
      }

      return reply
        .header('Content-Type', stored.mimeType)
        .header('Content-Length', stored.bytes.byteLength)
        .header('Content-Disposition', 'inline')
        .header('Cache-Control', 'private, no-store')
        .header('X-Content-Type-Options', 'nosniff')
        .send(stored.bytes);
    },
  );

  app.post<{ Params: { id: string }; Body: { text: string } }>(
    '/conversations/:id/messages',
    {
      async preValidation(request, reply) {
        if (typeof request.body?.text !== 'string') {
          return reply.code(400).send({ message: 'A text string is required' });
        }
      },
      schema: {
        params: conversationParams,
        body: {
          type: 'object',
          required: ['text'],
          properties: { text: { type: 'string', minLength: 1, maxLength: 4096, pattern: '\\S' } },
        },
      },
    },
    async (request, reply) => {
      if (!send) {
        return reply.code(503).send({ message: 'Conversation sending is not configured' });
      }
      const identity = parseConversationId(request.params.id);
      if (!identity) {
        return reply.code(404).send({ message: 'Conversation not found' });
      }

      const result = await send(identity, request.body.text);
      switch (result.kind) {
        case 'not-found':
          return reply.code(404).send({ message: 'Conversation not found' });
        case 'stored':
          return reply.code(201).send({ wamid: result.wamid, status: 'accepted', persisted: true });
        case 'accepted-without-history':
          request.log.error({ wamid: result.wamid }, 'Meta accepted the message but saving it failed');
          return reply.code(202).send({ wamid: result.wamid, status: 'accepted', persisted: false });
        case 'rejected':
          if (result.providerCode !== 131047) {
            request.log.warn({ providerCode: result.providerCode }, 'WhatsApp rejected an outgoing message');
          }
          return reply.code(result.providerCode === 131047 ? 422 : 502).send({
            status: 'rejected',
            message: result.providerCode === 131047 ? 'The WhatsApp customer service window has expired' : 'WhatsApp rejected the message',
            providerCode: result.providerCode,
          });
        case 'unknown':
          request.log.warn('Could not confirm WhatsApp send outcome');
          return reply.code(502).send({ status: 'unknown', message: 'WhatsApp acceptance could not be confirmed' });
      }
    },
  );

  app.post<{ Params: { id: string }; Body: { wamid: string; typing?: boolean } }>(
    '/conversations/:id/read',
    {
      async preValidation(request, reply) {
        const body = request.body;
        if (typeof body?.wamid !== 'string' || (body.typing !== undefined && typeof body.typing !== 'boolean')) {
          return reply.code(400).send({ message: 'A WAMID and optional boolean typing flag are required' });
        }
      },
      schema: {
        params: conversationParams,
        body: {
          type: 'object',
          required: ['wamid'],
          properties: {
            wamid: { type: 'string', pattern: '^wamid\\.\\S+$', maxLength: 512 },
            typing: { type: 'boolean' },
          },
        },
      },
    },
    async (request, reply) => {
      const identity = parseConversationId(request.params.id);
      const { wamid, typing = false } = request.body;
      if (!identity || !await reader.markRead(identity, wamid)) {
        return reply.code(404).send({ message: 'Incoming message not found in this conversation' });
      }

      const metaConfirmed = markRead ? await markRead(identity.phoneNumberId, wamid, typing) : false;
      if (markRead && !metaConfirmed) {
        request.log.warn({ wamid, typing }, 'WhatsApp did not confirm the read receipt');
      }

      return { wamid, status: 'read', typing, metaConfirmed };
    },
  );

  app.route<{ Params: { id: string } }>({
    method: ['GET', 'POST'],
    url: '/conversations/:id/agent',
    schema: { params: conversationParams },
    async handler(request, reply) {
      if (!agentControl) {
        return reply.code(503).send({ message: 'Conversation agent control is not configured' });
      }

      const identity = parseConversationId(request.params.id);
      const control = identity && await (request.method === 'POST'
        ? agentControl.resume(identity)
        : agentControl.get(identity));
      if (!control) {
        return reply.code(404).send({ message: 'Conversation not found' });
      }

      return serializeAgentControl(control);
    },
  });

  app.post<{ Params: { id: string } }>(
    '/conversations/:id/agent/pause',
    { schema: { params: conversationParams } },
    async (request, reply) => {
      if (!agentControl) {
        return reply.code(503).send({ message: 'Conversation agent control is not configured' });
      }
      const identity = parseConversationId(request.params.id);
      if (!identity) return reply.code(404).send({ message: 'Conversation not found' });
      const control = await agentControl.pause(identity);
      if (!control) return reply.code(404).send({ message: 'Conversation not found' });
      return serializeAgentControl(control);
    },
  );

  app.patch<{ Params: { id: string }; Body: { disabled: boolean } }>(
    '/conversations/:id/agent/contact-setting',
    {
      schema: {
        params: conversationParams,
        body: {
          type: 'object',
          required: ['disabled'],
          properties: { disabled: { type: 'boolean' } },
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      if (!agentControl) return reply.code(503).send({ message: 'Conversation agent control is not configured' });
      const identity = parseConversationId(request.params.id);
      if (!identity) return reply.code(404).send({ message: 'Conversation not found' });
      const control = await agentControl.setPermanentlyDisabled(identity, request.body.disabled);
      if (!control) return reply.code(404).send({ message: 'Conversation not found' });
      request.log.info({ conversationId: request.params.id, disabled: request.body.disabled }, 'Permanent contact agent setting updated');
      return serializeAgentControl(control);
    },
  );

  app.post<{ Params: { id: string } }>(
    '/conversations/:id/agent/context/reset',
    { schema: { params: conversationParams } },
    async (request, reply) => {
      if (!agentControl) {
        return reply.code(503).send({ message: 'Conversation agent control is not configured' });
      }
      const identity = parseConversationId(request.params.id);
      const control = identity && await agentControl.resetContext(identity);
      if (!control) {
        return reply.code(404).send({ message: 'Conversation not found' });
      }
      request.log.info({ conversationId: request.params.id, contextResetAfterRowId: control.contextResetAfterRowId?.toString() }, 'Agent context reset');
      return serializeAgentControl(control);
    },
  );
};
