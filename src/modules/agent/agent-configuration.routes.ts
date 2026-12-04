import type { FastifyPluginAsync } from 'fastify';
import type { PrismaClient } from '../../generated/prisma/client.ts';
import type { createStaffAuthService } from '../auth/staff-auth.ts';
import type { AgentConfigurationStore } from './agent-configuration.ts';
import type { AgentConfigurationData } from './agent-configuration.ts';
import { agentCustomToolsSchema, type AgentCustomTool } from './agent-tools.ts';
import { buildAgentInstructions } from './agent-prompt.ts';
import { createAgentTools } from './openai-agent.ts';

interface ConfigurationRoutesOptions {
  auth: ReturnType<typeof createStaffAuthService>;
  configuration: AgentConfigurationStore;
  db: PrismaClient;
  metaAccessToken?: string;
  metaCatalogId?: string;
  paymentDetails?: string;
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

function metaGraphErrorLogFields(body: unknown) {
  if (typeof body !== 'object' || body === null || !('error' in body)) return {};
  const error = (body as { error?: unknown }).error;
  if (typeof error !== 'object' || error === null) return {};
  const fields = error as Record<string, unknown>;
  return {
    ...(typeof fields.code === 'number' ? { providerCode: fields.code } : {}),
    ...(typeof fields.error_subcode === 'number' ? { providerSubcode: fields.error_subcode } : {}),
    ...(typeof fields.type === 'string' ? { providerType: fields.type.slice(0, 120) } : {}),
    ...(typeof fields.message === 'string' ? { providerMessage: fields.message.slice(0, 500) } : {}),
    ...(typeof fields.error_user_title === 'string' ? { providerTitle: fields.error_user_title.slice(0, 200) } : {}),
    ...(typeof fields.error_user_msg === 'string' ? { providerUserMessage: fields.error_user_msg.slice(0, 500) } : {}),
    ...(typeof fields.fbtrace_id === 'string' ? { fbtraceId: fields.fbtrace_id.slice(0, 100) } : {}),
  };
}

export const agentConfigurationRoutes: FastifyPluginAsync<ConfigurationRoutesOptions> = async (app, { auth, configuration, db, metaAccessToken, metaCatalogId, paymentDetails }) => {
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

  app.post<{ Body: { configuration: AgentConfigurationData; messages: Array<{ role: 'user' | 'assistant'; content: string }> } }>('/admin/agent/test-chat', {
    bodyLimit: 4 * 1024 * 1024,
    schema: { body: {
      type: 'object', required: ['configuration', 'messages'], additionalProperties: false,
      properties: {
        configuration: { type: 'object' },
        messages: { type: 'array', minItems: 1, maxItems: 20, items: {
          type: 'object', required: ['role', 'content'], additionalProperties: false,
          properties: { role: { type: 'string', enum: ['user', 'assistant'] }, content: { type: 'string', minLength: 1, maxLength: 3000 } },
        } },
      },
    } },
  }, async (request, reply) => {
    let settings: AgentConfigurationData;
    try {
      settings = configuration.validate(request.body.configuration);
    } catch (error) {
      return reply.code(400).send({ message: error instanceof Error ? error.message : 'La configuración de prueba no es válida.' });
    }
    if (request.body.messages.at(-1)?.role !== 'user') {
      return reply.code(400).send({ message: 'El último mensaje debe ser del usuario.' });
    }
    const apiKey = await configuration.getOpenAiApiKey() ?? process.env.OPENAI_API_KEY;
    if (!apiKey) return reply.code(409).send({ message: 'Configura la API key de OpenAI en Ajustes antes de probar el agente.' });

    const capabilities = {
      sendCatalogImage: Boolean(settings.tools.send_catalog_image && metaAccessToken && settings.menuImageUrl),
      sendProductImage: Boolean(metaAccessToken && settings.menuItems.some((product) => product.enabled && product.mediaUrls?.length)),
      sendMetaCatalogProduct: Boolean(metaAccessToken && metaCatalogId && settings.menuItems.some((product) => product.enabled && product.metaProductRetailerId)),
      createOrder: settings.tools.create_customer_order,
      managePipeline: true,
    };
    const tools = createAgentTools(settings, capabilities);
    const instructions = `${buildAgentInstructions(settings, capabilities, paymentDetails)}\n\nMODO DE PRUEBA: esta conversación es una simulación privada. Las herramientas están en modo simulado. Nunca afirmes que un mensaje, imagen, pedido o transferencia a una persona se realizó realmente. Explica brevemente qué habría hecho el agente; no ejecutes acciones externas ni escribas datos.`;
    let input: unknown[] = request.body.messages;
    try {
      for (let round = 0; round <= 3; round += 1) {
        const response = await fetch('https://api.openai.com/v1/responses', {
          method: 'POST', signal: AbortSignal.timeout(60_000),
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ model: settings.model, reasoning: { effort: 'none' }, max_output_tokens: 700, store: false,
            instructions, input, ...(tools.length ? { tools, tool_choice: 'auto', parallel_tool_calls: false } : {}) }),
        });
        if (!response.ok) {
          request.log.warn({ status: response.status }, 'Agent test chat request failed');
          return reply.code(502).send({ message: 'OpenAI no pudo generar una respuesta de prueba. Revisa la API key y vuelve a intentar.' });
        }
        const result = await response.json() as { output?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }>; call_id?: string; name?: string; arguments?: string }> };
        const calls = result.output?.filter((item) => item.type === 'function_call') ?? [];
        if (!calls.length) {
          const text = result.output?.filter((item) => item.type === 'message').flatMap((item) => item.content ?? [])
            .filter((item) => item.type === 'output_text' && typeof item.text === 'string').map((item) => item.text).join('\n').trim();
          if (!text) return reply.code(502).send({ message: 'OpenAI devolvió una respuesta vacía. Intenta de nuevo.' });
          return { reply: text };
        }
        if (round === 3) return reply.code(502).send({ message: 'El agente solicitó demasiadas acciones durante la simulación.' });
        const outputs: Array<{ type: 'function_call_output'; call_id: string; output: string }> = [];
        for (const call of calls) {
          if (!call.call_id || !tools.some((tool) => tool.name === call.name)) return reply.code(502).send({ message: 'El agente pidió una herramienta no disponible.' });
          let argumentsValue: unknown = {};
          try { argumentsValue = call.arguments ? JSON.parse(call.arguments) : {}; } catch { return reply.code(502).send({ message: 'El agente generó parámetros inválidos.' }); }
          const productCode = typeof argumentsValue === 'object' && argumentsValue !== null && 'product_code' in argumentsValue
            ? (argumentsValue as { product_code?: unknown }).product_code : undefined;
          const product = typeof productCode === 'string' ? settings.menuItems.find((item) => item.code === productCode) : undefined;
          outputs.push({ type: 'function_call_output', call_id: call.call_id, output: JSON.stringify({
            status: 'simulated', action: call.name,
            ...(product ? { product: product.name } : {}),
            ...(call.name === 'move_conversation_pipeline' && typeof argumentsValue === 'object' && argumentsValue !== null && 'stage' in argumentsValue
              ? { proposedStage: (argumentsValue as { stage?: unknown }).stage }
              : {}),
            ...(call.name === 'create_customer_order' ? { proposedOrder: argumentsValue } : {}),
            note: 'No se envió nada, no se guardó ningún pedido y no se ejecutó ninguna acción externa.',
          }) });
        }
        input = [...input, ...(result.output ?? []), ...outputs];
      }
    } catch (error) {
      if (error instanceof Error && 'statusCode' in error && typeof error.statusCode === 'number') throw error;
      request.log.warn({ error: error instanceof Error ? error.name : 'UnknownError' }, 'Agent test chat failed');
      return reply.code(502).send({ message: 'No se pudo completar la prueba. Intenta de nuevo.' });
    }
    return reply.code(502).send({ message: 'No se pudo completar la simulación.' });
  });

  app.get('/admin/meta/catalog-products', async (request, reply) => {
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
        const body: unknown = await response.json().catch(() => undefined);
        if (!response.ok || typeof body !== 'object' || body === null || !('data' in body) || !Array.isArray(body.data)) {
          request.log.warn({ catalogId: metaCatalogId, status: response.status, ...metaGraphErrorLogFields(body) }, 'Meta catalog product listing failed');
          return reply.code(502).send({ message: 'Meta no pudo devolver los productos del catálogo. Revisa el catálogo, token y permisos.' });
        }
        const receivedCount = body.data.length;
        for (const item of body.data as Array<Record<string, unknown>>) {
          if (typeof item.retailer_id !== 'string' || typeof item.name !== 'string') continue;
          products.push({ retailer_id: item.retailer_id, name: item.name,
            ...(typeof item.image_url === 'string' ? { image_url: item.image_url } : {}),
            ...(typeof item.price === 'string' ? { price: item.price } : {}),
            ...(typeof item.currency === 'string' ? { currency: item.currency } : {}),
            ...(typeof item.availability === 'string' ? { availability: item.availability } : {}) });
        }
        const next = (body as { paging?: { next?: unknown } }).paging?.next;
        if (typeof next !== 'string') {
          request.log.info({ catalogId: metaCatalogId, page, receivedCount, usableCount: products.length,
            productSamples: products.slice(0, 40).map((product) => ({ retailerId: product.retailer_id, name: product.name, hasImage: Boolean(product.image_url), availability: product.availability ?? null })) }, 'Meta catalog products fetched');
          break;
        }
        const nextUrl = new URL(next);
        if (nextUrl.protocol !== 'https:' || nextUrl.hostname !== 'graph.facebook.com') break;
        url = nextUrl;
      }
      products.sort((a, b) => a.name.localeCompare(b.name, 'es'));
      return { catalogId: metaCatalogId, products };
    } catch {
      request.log.warn({ catalogId: metaCatalogId, error: 'Meta catalog request failed or timed out' }, 'Meta catalog product listing failed');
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
