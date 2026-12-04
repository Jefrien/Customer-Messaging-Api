import type { FastifyPluginAsync } from 'fastify';
import type { PrismaClient } from '../../generated/prisma/client.ts';
import type { createStaffAuthService } from '../auth/staff-auth.ts';
import type { AgentConfigurationStore } from './agent-configuration.ts';
import { agentCustomToolsSchema, type AgentCustomTool } from './agent-tools.ts';

interface ConfigurationRoutesOptions {
  auth: ReturnType<typeof createStaffAuthService>;
  configuration: AgentConfigurationStore;
  db: PrismaClient;
  metaAccessToken?: string;
  metaCatalogId?: string;
}

interface ConfigurationBody {
  expectedVersion: number;
  model: string;
  instructions: string;
  operationalRules: string;
  knowledge: string;
  menuImageUrl: string | null;
  menuItems: Array<{
    code: string;
    category: string;
    name: string;
    price: number;
    kind: 'cake' | 'regular' | 'instant';
    enabled: boolean;
    chocolateBreadAllowed: boolean;
    mediaUrls: string[];
    metaProductRetailerId: string | null;
  }>;
  menuCategories: string[];
  tools: {
    send_catalog_image: boolean;
    create_customer_order: boolean;
    request_human_handoff: true;
  };
  customTools: AgentCustomTool[];
}

const bodySchema = {
  type: 'object',
  required: ['expectedVersion', 'model', 'instructions', 'operationalRules', 'knowledge', 'menuImageUrl', 'menuItems', 'menuCategories', 'tools', 'customTools'],
  properties: {
    expectedVersion: { type: 'integer', minimum: 1 },
    model: { type: 'string', minLength: 1, maxLength: 100 },
    instructions: { type: 'string', maxLength: 20_000 },
    operationalRules: { type: 'string', maxLength: 30_000 },
    knowledge: { type: 'string', minLength: 1, maxLength: 60_000 },
    menuImageUrl: { anyOf: [{ type: 'string', maxLength: 2048 }, { type: 'null' }] },
    menuItems: {
      type: 'array',
      minItems: 1,
      maxItems: 200,
      items: {
        type: 'object',
        required: ['code', 'category', 'name', 'price', 'kind', 'enabled', 'chocolateBreadAllowed', 'mediaUrls', 'metaProductRetailerId'],
        properties: {
          code: { type: 'string', minLength: 2, maxLength: 64, pattern: '^[a-z0-9_]+$' },
          category: { type: 'string', minLength: 1, maxLength: 80 },
          name: { type: 'string', minLength: 1, maxLength: 160 },
          price: { type: 'integer', minimum: 0, maximum: 1000000 },
          kind: { type: 'string', enum: ['cake', 'regular', 'instant'] },
          enabled: { type: 'boolean' },
          chocolateBreadAllowed: { type: 'boolean' },
          mediaUrls: { type: 'array', maxItems: 8, items: { type: 'string', maxLength: 2048 } },
          metaProductRetailerId: { anyOf: [{ type: 'string', minLength: 1, maxLength: 100 }, { type: 'null' }] },
        },
        additionalProperties: false,
      },
    },
    menuCategories: {
      type: 'array',
      minItems: 1,
      maxItems: 50,
      items: { type: 'string', minLength: 1, maxLength: 80 },
    },
    tools: {
      type: 'object',
      required: ['send_catalog_image', 'create_customer_order', 'request_human_handoff'],
      properties: {
        send_catalog_image: { type: 'boolean' },
        create_customer_order: { type: 'boolean' },
        request_human_handoff: { const: true },
      },
      additionalProperties: false,
    },
    customTools: agentCustomToolsSchema,
  },
  additionalProperties: false,
};

function bearerToken(authorization: string | undefined) {
  return /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(authorization ?? '')?.[1];
}

export const agentConfigurationRoutes: FastifyPluginAsync<ConfigurationRoutesOptions> = async (app, { auth, configuration, db, metaAccessToken, metaCatalogId }) => {
  app.addHook('onRequest', async (request, reply) => {
    const token = bearerToken(request.headers.authorization);
    if (!token || !await auth.authenticate(token)) {
      return reply.header('WWW-Authenticate', 'Bearer').code(401).send({ message: 'An administrator session is required' });
    }
  });

  app.get('/admin/agent/config', async () => ({
    current: await configuration.get(),
    history: await configuration.history(),
  }));

  app.get('/admin/meta/catalog-products', async (_request, reply) => {
    if (!metaAccessToken || !metaCatalogId || !/^\d+$/.test(metaCatalogId)) {
      return reply.code(503).send({ message: 'Configura META_ACCESS_TOKEN y META_CATALOG_ID en el servidor para consultar el catálogo de Meta.' });
    }
    const products: Array<{ retailer_id: string; name: string; image_url?: string; price?: string; currency?: string; availability?: string }> = [];
    let url = new URL(`https://graph.facebook.com/v27.0/${metaCatalogId}/products`);
    url.searchParams.set('fields', 'retailer_id,name,image_url,price,currency,availability');
    url.searchParams.set('limit', '100');
    try {
      for (let page = 0; page < 20 && products.length < 2000; page += 1) {
        const response = await fetch(url, { headers: { Authorization: `Bearer ${metaAccessToken}` }, redirect: 'error', signal: AbortSignal.timeout(10_000) });
        const body: unknown = await response.json();
        if (!response.ok || typeof body !== 'object' || body === null || !('data' in body) || !Array.isArray(body.data)) {
          return reply.code(502).send({ message: 'Meta no pudo devolver los productos del catálogo. Revisa el catálogo, token y permisos.' });
        }
        for (const item of body.data as Array<Record<string, unknown>>) {
          if (typeof item.retailer_id !== 'string' || typeof item.name !== 'string') continue;
          products.push({ retailer_id: item.retailer_id, name: item.name,
            ...(typeof item.image_url === 'string' ? { image_url: item.image_url } : {}),
            ...(typeof item.price === 'string' ? { price: item.price } : {}),
            ...(typeof item.currency === 'string' ? { currency: item.currency } : {}),
            ...(typeof item.availability === 'string' ? { availability: item.availability } : {}) });
        }
        const next = (body as { paging?: { next?: unknown } }).paging?.next;
        if (typeof next !== 'string') break;
        const nextUrl = new URL(next);
        if (nextUrl.protocol !== 'https:' || nextUrl.hostname !== 'graph.facebook.com') break;
        url = nextUrl;
      }
      products.sort((a, b) => a.name.localeCompare(b.name, 'es'));
      return { catalogId: metaCatalogId, products };
    } catch {
      return reply.code(502).send({ message: 'No se pudo conectar con el catálogo de Meta. Intenta sincronizar de nuevo.' });
    }
  });

  app.get('/admin/agent/test-mode', async () => {
    const settings = await db.agentRuntimeSettings.findUnique({ where: { id: 'primary' } });
    return { enabled: settings?.testModeEnabled ?? false, phoneNumber: settings?.testPhoneNumber ?? '' };
  });

  app.put<{ Body: { enabled: boolean; phoneNumber: string } }>('/admin/agent/test-mode', {
    schema: {
      body: {
        type: 'object', required: ['enabled', 'phoneNumber'],
        properties: { enabled: { type: 'boolean' }, phoneNumber: { type: 'string', maxLength: 32, pattern: '^[+0-9()\\s-]*$' } },
        additionalProperties: false,
      },
    },
  }, async (request, reply) => {
    const phoneNumber = request.body.phoneNumber.replace(/\D/g, '');
    if (phoneNumber && (phoneNumber.length < 8 || phoneNumber.length > 15)) {
      return reply.code(400).send({ message: 'El número de prueba debe tener entre 8 y 15 dígitos, incluido el código de país.' });
    }
    if (request.body.enabled && !phoneNumber) {
      return reply.code(400).send({ message: 'Agrega un número válido antes de activar el modo de prueba.' });
    }
    const settings = await db.agentRuntimeSettings.upsert({
      where: { id: 'primary' },
      create: { id: 'primary', testModeEnabled: request.body.enabled, testPhoneNumber: phoneNumber || null },
      update: { testModeEnabled: request.body.enabled, testPhoneNumber: phoneNumber || null },
    });
    return { enabled: settings.testModeEnabled, phoneNumber: settings.testPhoneNumber ?? '' };
  });

  app.put<{ Body: ConfigurationBody }>(
    '/admin/agent/config',
    { bodyLimit: 4 * 1024 * 1024, schema: { body: bodySchema } },
    async (request, reply) => {
      const token = bearerToken(request.headers.authorization)!;
      const user = await auth.authenticate(token);
      if (!user) return reply.code(401).send({ message: 'An administrator session is required' });
      try {
        const { expectedVersion, ...input } = request.body;
        const current = await configuration.publish(expectedVersion, input, user.email);
        return { current, history: await configuration.history() };
      } catch (error) {
        if (error instanceof Error && error.name === 'AgentConfigurationConflictError') {
          return reply.code(409).send({ message: 'La configuración cambió en otra sesión. Recarga antes de guardar.' });
        }
        if (error instanceof Error && error.name === 'AgentConfigurationValidationError') {
          return reply.code(400).send({ message: error.message });
        }
        throw error;
      }
    },
  );

  app.post<{ Params: { version: string }; Body: { expectedVersion: number } }>(
    '/admin/agent/config/versions/:version/restore',
    {
      schema: {
        params: {
          type: 'object',
          required: ['version'],
          properties: { version: { type: 'string', pattern: '^[1-9][0-9]{0,8}$' } },
        },
        body: {
          type: 'object',
          required: ['expectedVersion'],
          properties: { expectedVersion: { type: 'integer', minimum: 1 } },
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      const token = bearerToken(request.headers.authorization)!;
      const user = await auth.authenticate(token);
      if (!user) return reply.code(401).send({ message: 'An administrator session is required' });
      try {
        const current = await configuration.restore(Number(request.params.version), request.body.expectedVersion, user.email);
        if (!current) return reply.code(404).send({ message: 'No se encontró esa versión' });
        return { current, history: await configuration.history() };
      } catch (error) {
        if (error instanceof Error && error.name === 'AgentConfigurationConflictError') {
          return reply.code(409).send({ message: 'La configuración cambió en otra sesión. Recarga antes de restaurar.' });
        }
        throw error;
      }
    },
  );
};
