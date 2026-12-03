import { createHash, timingSafeEqual } from 'node:crypto';
import type { FastifyPluginAsync } from 'fastify';
import type { createConversationAgentControl } from '../agent/conversation-agent-control.ts';
import type { ConversationAgentControl } from '../agent/conversation-agent-control.ts';
import type { createConversationSender } from './send-conversation-message.ts';
import type { ConversationMessage, ConversationReader } from './conversation-reader.ts';
import { conversationId, encodeOpaque, parseConversationId, parseListCursor, parseRowId } from './conversation-pagination.ts';

export interface ConversationRoutesOptions {
  token?: string;
  reader: ConversationReader;
  agentControl?: ReturnType<typeof createConversationAgentControl>;
  send?: ReturnType<typeof createConversationSender>;
  markRead?: (phoneNumberId: string, wamid: string, typing: boolean) => Promise<boolean>;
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
    status: control.pausedAt ? 'paused' : 'enabled',
    pausedAt: control.pausedAt,
    resumedAt: control.resumedAt,
    contextResetAfterRowId: control.contextResetAfterRowId?.toString() ?? null,
  };
}

function digest(value: string) {
  return createHash('sha256').update(value).digest();
}

export const conversationRoutes: FastifyPluginAsync<ConversationRoutesOptions> = async (app, { token, reader, send, markRead, agentControl }) => {
  const expected = token ? digest(token) : undefined;

  app.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (!expected) {
      return reply.code(503).send({ message: 'Conversation access is not configured' });
    }

    const match = /^Bearer ([^\s,]+)$/i.exec(request.headers.authorization ?? '');
    if (!match || !timingSafeEqual(digest(match[1]), expected)) {
      return reply.header('WWW-Authenticate', 'Bearer').code(401).send({ message: 'Unauthorized' });
    }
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
    return {
      items: items.map(({ identity, latestMessage, ...peer }) => ({
        id: conversationId(identity),
        accountId: identity.accountId,
        phoneNumberId: identity.phoneNumberId,
        ...peer,
        latestMessage: serializeMessage(latestMessage),
      })),
      nextCursor: rows.length > size
        ? encodeOpaque([String(snapshot), String(items[size - 1].latestMessage.rowId)])
        : null,
    };
  });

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
      if (!markRead) {
        return reply.code(503).send({ message: 'WhatsApp read receipts are not configured' });
      }

      const identity = parseConversationId(request.params.id);
      const { wamid, typing = false } = request.body;
      if (!identity || !await reader.hasIncomingMessage(identity, wamid)) {
        return reply.code(404).send({ message: 'Incoming message not found in this conversation' });
      }

      if (!await markRead(identity.phoneNumberId, wamid, typing)) {
        request.log.warn({ wamid, typing }, 'WhatsApp did not confirm the read receipt');
        return reply.code(502).send({ message: 'WhatsApp did not confirm the read receipt' });
      }

      return { wamid, status: 'read', typing };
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
