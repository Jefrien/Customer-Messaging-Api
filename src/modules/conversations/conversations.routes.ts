import { createHash, timingSafeEqual } from 'node:crypto';
import type { FastifyPluginAsync } from 'fastify';
import type { ConversationMessage, ConversationReader } from './conversation-reader.ts';
import { conversationId, encodeOpaque, parseConversationId, parseListCursor, parseRowId } from './conversation-pagination.ts';

export interface ConversationRoutesOptions {
  token?: string;
  reader: ConversationReader;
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

function serializeMessage({ rowId: _rowId, ...message }: ConversationMessage) {
  return message;
}

function digest(value: string) {
  return createHash('sha256').update(value).digest();
}

export const conversationRoutes: FastifyPluginAsync<ConversationRoutesOptions> = async (app, { token, reader }) => {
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
        params: { type: 'object', required: ['id'], properties: { id: { type: 'string', maxLength: 2048 } } },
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
};
