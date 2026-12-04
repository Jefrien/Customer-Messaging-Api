import type { PrismaClient } from '../../generated/prisma/client.ts';
import { conversationFilter, conversationKey, resolveConversationIdentity } from '../conversations/conversation-scope.ts';
import type { IncomingMessage, JsonObject, JsonValue } from '../conversations/conversation-event.ts';
import type { Agent } from './agent.ts';
import type { ClaimedAgentJob } from './prisma-agent-queue.ts';
import type { createCatalogImageSender } from './send-catalog-image.ts';
import type { createProductImageSender } from './send-product-image.ts';
import type { createMetaCatalogProductSender } from './send-meta-catalog-product.ts';
import type { CreateOrderInput } from './create-customer-order.ts';
import type { createCustomerOrder } from './create-customer-order.ts';
import { recordAgentHandoff } from './create-customer-order.ts';
import type { SendText } from '../conversations/send-conversation-message.ts';
import type { SendImage } from '../whatsapp/cloud-api.ts';
import { type AgentConfigurationData, type AgentConfigurationStore } from './agent-configuration.ts';
import { defaultAgentMenu, type AgentMenuProduct } from './agent-menu.ts';
import { buildAgentInstructions, type AgentPromptCapabilities } from './agent-prompt.ts';
import { customToolFunction, createCustomToolExecutor } from './execute-custom-tool.ts';
import { createAgentTraceBuffer, type AgentTraceBuffer } from './agent-trace.ts';
import type { createConversationPipelineService, PipelineLostReason, PipelineStage } from '../conversations/conversation-pipeline.ts';

const defaultModel = 'gpt-6-luna';
const maxHistoryMessages = 12;

interface OpenAIResponse {
  output?: Array<{
    type?: string;
    content?: Array<{ type?: string; text?: string }>;
    call_id?: string;
    name?: string;
    arguments?: string;
  }>;
}

interface OpenAIAgentOptions {
  apiKey?: string;
  db: PrismaClient;
  model?: string;
  paymentDetails?: string;
  sendCatalogImage?: ReturnType<typeof createCatalogImageSender>;
  sendProductImage?: ReturnType<typeof createProductImageSender>;
  sendMetaCatalogProduct?: ReturnType<typeof createMetaCatalogProductSender>;
  sendCustomMessage?: SendText;
  sendCustomImage?: SendImage;
  onThinking?: (message: IncomingMessage) => Promise<boolean | void>;
  createOrder?: ReturnType<typeof createCustomerOrder>;
  configuration?: AgentConfigurationStore;
  movePipeline?: ReturnType<typeof createConversationPipelineService>['move'];
  markConversationPersonal?: ReturnType<typeof createConversationPipelineService>['markPersonal'];
}

const catalogImageTool = {
  type: 'function',
  name: 'send_catalog_image',
  description: 'Envía la imagen oficial del menú por WhatsApp. Úsala antes de responder preguntas sobre menú, precios o tamaños de pasteles. No la uses para otras imágenes.',
  strict: true,
  parameters: { type: 'object', properties: {}, required: [], additionalProperties: false },
};

function customerOrderTool(menu: readonly AgentMenuProduct[]) {
  return {
    type: 'function',
    name: 'create_customer_order',
    description: 'Registra un pedido que el cliente ya aceptó. Usa solo los códigos y precios disponibles del catálogo; pide cualquier dato faltante antes. La fecha/hora debe ser ISO local de Guatemala con -06:00. La herramienta calcula el total y decide si requiere pago anticipado o revisión humana.',
    strict: true,
    parameters: {
      type: 'object',
      properties: {
        customer_name: { type: 'string' },
        requested_at: { type: 'string' },
        fulfillment: { type: 'string', enum: ['pickup', 'delivery'] },
        delivery_address: { type: ['string', 'null'] },
        customer_notes: { type: ['string', 'null'] },
        items: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              product_code: { type: 'string', enum: menu.filter((product) => product.enabled).map((product) => product.code) },
              quantity: { type: 'integer' },
              cake_options: {
                type: ['object', 'null'],
                properties: {
                  bread: { type: 'string', enum: ['vanilla', 'chocolate'] },
                  theme: { type: 'boolean' },
                  edible_photo: { type: 'boolean' },
                  syrup: { type: 'string', enum: ['none', 'three_milks', 'coffee', 'strawberry', 'peach', 'regular_milk'] },
                  filling: { type: 'string', enum: ['none', 'strawberry', 'peach', 'dulce_de_leche', 'jam'] },
                  writing: { type: ['string', 'null'] },
                },
                required: ['bread', 'theme', 'edible_photo', 'syrup', 'filling', 'writing'],
                additionalProperties: false,
              },
              notes: { type: ['string', 'null'] },
            },
            required: ['product_code', 'quantity', 'cake_options', 'notes'],
            additionalProperties: false,
          },
        },
      },
      required: ['customer_name', 'requested_at', 'fulfillment', 'delivery_address', 'customer_notes', 'items'],
      additionalProperties: false,
    },
  };
}

export function productImageTool(menu: readonly AgentMenuProduct[]) {
  const imageProducts = menu.filter((product) => product.enabled && product.mediaUrls?.length);
  return {
    type: 'function',
    name: 'send_product_image',
    description: 'Envía por WhatsApp una foto representativa de un producto cuando el cliente la pida explícitamente. No uses esta herramienta para enviar el menú general.',
    strict: true,
    parameters: {
      type: 'object',
      properties: { product_code: { type: 'string', enum: imageProducts.map((product) => product.code) } },
      required: ['product_code'],
      additionalProperties: false,
    },
  };
}

export function metaCatalogProductTool(menu: readonly AgentMenuProduct[]) {
  const linked = menu.filter((product) => product.enabled && product.metaProductRetailerId);
  const productChoices = linked.map((product) => `${product.code} = ${product.name} (Q${product.price})`).join('; ');
  return {
    type: 'function', name: 'send_meta_catalog_product',
    description: `Envía al cliente la ficha nativa del producto solicitado desde el catálogo Meta conectado a WhatsApp. Elige exactamente el producto que el cliente nombró; no selecciones otro por el contexto anterior. Productos vinculados: ${productChoices}.`,
    strict: true,
    parameters: { type: 'object', properties: { product_code: { type: 'string', description: 'Código del producto vinculado cuyo nombre coincide con lo que pidió el cliente.', enum: linked.map((product) => product.code) } }, required: ['product_code'], additionalProperties: false },
  };
}

function normalizeProductText(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase();
}

function safeToolArguments(name: string, value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
  const args = value as Record<string, unknown>;
  if (name === 'send_meta_catalog_product' || name === 'send_product_image') {
    return typeof args.product_code === 'string' ? { productCode: args.product_code } : {};
  }
  if (name === 'request_human_handoff') {
    return typeof args.reason === 'string' ? { reason: args.reason } : {};
  }
  if (name === 'move_conversation_pipeline') {
    return {
      ...(typeof args.stage === 'string' ? { stage: args.stage } : {}),
      ...(typeof args.lost_reason === 'string' ? { lostReason: args.lost_reason } : {}),
    };
  }
  if (name === 'create_customer_order') {
    const items = Array.isArray(args.items) ? args.items : [];
    return {
      itemCount: items.length,
      products: items.slice(0, 20).flatMap((item) => {
        if (typeof item !== 'object' || item === null || Array.isArray(item)) return [];
        const entry = item as Record<string, unknown>;
        return typeof entry.product_code === 'string' ? [{
          productCode: entry.product_code,
          ...(typeof entry.quantity === 'number' ? { quantity: entry.quantity } : {}),
        }] : [];
      }),
    };
  }
  return {};
}

function recordToolOutcome(trace: AgentTraceBuffer, name: string, result: unknown) {
  const value = typeof result === 'object' && result !== null && !Array.isArray(result)
    ? result as Record<string, unknown>
    : {};
  const outcome = typeof value.status === 'string' ? value.status
    : typeof value.outcome === 'string' ? value.outcome
      : 'completed';
  const level = ['failed', 'rejected', 'invalid', 'error'].includes(outcome) ? 'ERROR'
    : ['unknown', 'unavailable', 'interrupted'].includes(outcome) ? 'WARNING'
      : 'INFO';
  trace.add({
    event: 'tool.result', level,
    summary: `${name}: ${outcome}`,
    details: {
      tool: name,
      outcome,
      ...(typeof value.reason === 'string' ? { reason: value.reason.slice(0, 120) } : {}),
      ...(typeof value.providerCode === 'number' ? { providerCode: value.providerCode } : {}),
      ...(typeof value.product === 'string' ? { product: value.product.slice(0, 160) } : {}),
    },
  });
}

function imageSendNeedsHandoff(result: unknown) {
  if (typeof result !== 'object' || result === null || Array.isArray(result)) return false;
  const status = (result as Record<string, unknown>).status;
  return status === 'failed' || status === 'unknown' || status === 'unavailable';
}

function resolveExplicitMetaProductCode(requestText: string, selectedCode: string, menu: readonly AgentMenuProduct[]) {
  const linked = menu.filter((product) => product.enabled && product.metaProductRetailerId);
  const normalizedRequest = normalizeProductText(requestText);
  const productTokens = linked.map((product) => ({
    product,
    tokens: normalizeProductText(product.name).match(/[a-z0-9]+/g)?.filter((token) => token.length >= 5) ?? [],
  }));
  const explicitMatches = productTokens.flatMap(({ product, tokens }) => {
    const uniqueTokens = tokens.filter((token) => productTokens.filter((entry) => entry.tokens.includes(token)).length === 1);
    return uniqueTokens.some((token) => normalizedRequest.includes(token)) ? [product] : [];
  });
  const uniqueMatches = [...new Map(explicitMatches.map((product) => [product.code, product])).values()];
  return uniqueMatches.length === 1 ? uniqueMatches[0]!.code : selectedCode;
}

const humanHandoffTool = {
  type: 'function',
  name: 'request_human_handoff',
  description: 'Pausa este hilo y lo entrega al personal. Úsala para pedidos de pastel dentro de 4 horas, productos o diseños inciertos, envío a domicilio, reclamos, cambios, pagos no verificables o cuando el cliente pide una persona.',
  strict: true,
  parameters: {
    type: 'object',
    properties: {
      reason: { type: 'string', enum: ['URGENT_ORDER', 'UNSUPPORTED_PRODUCT', 'OPERATOR_REQUESTED', 'BUSINESS_REVIEW'] },
      summary: { type: 'string' },
    },
    required: ['reason', 'summary'],
    additionalProperties: false,
  },
};

export const moveConversationPipelineTool = {
  type: 'function',
  name: 'move_conversation_pipeline',
  description: 'Mueve esta conversación entre etapas del pipeline comercial interno cuando haya un avance claro. No marques la oportunidad como ganada; eso lo confirma el equipo.',
  strict: true,
  parameters: {
    type: 'object',
    properties: {
      stage: { type: 'string', enum: ['IN_PROGRESS', 'QUOTED', 'WAITING_CUSTOMER', 'ORDER_DRAFT', 'LOST'] },
      lost_reason: { type: ['string', 'null'], enum: ['NO_RESPONSE', 'PRICE', 'DATE_UNAVAILABLE', 'BOUGHT_ELSEWHERE', 'NOT_INTERESTED', 'OTHER', null] },
      note: { type: ['string', 'null'] },
    },
    required: ['stage', 'lost_reason', 'note'],
    additionalProperties: false,
  },
};

function textFromPayload(payload: JsonObject): string | undefined {
  const text = payload.text;
  if (typeof text === 'object' && text !== null && !Array.isArray(text)) {
    const body = text.body;
    if (typeof body === 'string') return body;
  }

  const button = payload.button;
  if (typeof button === 'object' && button !== null && !Array.isArray(button)) {
    const buttonText = button.text;
    if (typeof buttonText === 'string') return buttonText;
  }

  const interactive = payload.interactive;
  if (typeof interactive === 'object' && interactive !== null && !Array.isArray(interactive)) {
    const buttonReply = interactive.button_reply;
    if (typeof buttonReply === 'object' && buttonReply !== null && !Array.isArray(buttonReply)) {
      const title = buttonReply.title;
      if (typeof title === 'string') return title;
    }

    const listReply = interactive.list_reply;
    if (typeof listReply === 'object' && listReply !== null && !Array.isArray(listReply)) {
      const title = listReply.title;
      if (typeof title === 'string') return title;
    }
  }
}

function asJsonObject(value: JsonValue): JsonObject | undefined {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) return value;
}

function shouldSendCatalogImage(text: string) {
  const normalized = text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  if (/\b(no|nunca)\b(?:\W+\w+){0,5}\W+\b(menu|catalogo|carta)\b/.test(normalized)) return false;
  if (/\b(menu|catalogo|carta)\b/.test(normalized)) return true;
  return /\b(pastel(?:es)?|torta(?:s)?)\b/.test(normalized) &&
    /\b(precio(?:s)?|cuanto|cuesta|cuestan|vale|valen|tamano(?:s)?|porcion(?:es)?)\b/.test(normalized);
}

export function createAgentTools(settings: AgentConfigurationData, capabilities: AgentPromptCapabilities) {
  const tools: Array<Record<string, unknown> & { name: string }> = [];
  if (settings.tools.send_catalog_image && capabilities.sendCatalogImage) tools.push(catalogImageTool);
  if (capabilities.sendProductImage) tools.push(productImageTool(settings.menuItems));
  if (capabilities.sendMetaCatalogProduct) tools.push(metaCatalogProductTool(settings.menuItems));
  if (settings.tools.create_customer_order && capabilities.createOrder) tools.push(customerOrderTool(settings.menuItems));
  if (settings.tools.request_human_handoff) tools.push(humanHandoffTool);
  if (capabilities.managePipeline) tools.push(moveConversationPipelineTool);
  tools.push(...settings.customTools.filter((tool) => tool.enabled).map(customToolFunction));
  return tools;
}

export function createOpenAIAgent({ apiKey, db, model = defaultModel, paymentDetails, sendCatalogImage, sendProductImage, sendMetaCatalogProduct, sendCustomMessage, sendCustomImage, onThinking, createOrder, configuration, movePipeline, markConversationPersonal }: OpenAIAgentOptions): Agent {
  const executeCustomTool = createCustomToolExecutor(db, sendCustomMessage, sendCustomImage);
  return {
    async onIncomingMessage(message: IncomingMessage, signal: AbortSignal, job?: ClaimedAgentJob) {
      const identity = resolveConversationIdentity(message);
      if (!identity) return;
      const trace = createAgentTraceBuffer(db, conversationKey(identity), job?.id);
      const currentText = textFromPayload(message.payload);
      try {
        trace.add({ event: 'agent.started', level: 'INFO', summary: 'El agente comenzó a procesar el mensaje', details: { model: model } });
        if (!currentText) {
          trace.add({ event: 'agent.skipped', level: 'WARNING', summary: 'El mensaje no contiene texto procesable' });
          return;
        }

        const settings = await configuration?.get();
        const normalizedText = currentText.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
        if (/\b(foto|fotos|imagen|imagenes|mandame|envia|muestra)\b/.test(normalizedText)) {
          console.info('Agent product photo request evaluated', {
            metaProductSenderConfigured: Boolean(sendMetaCatalogProduct),
            linkedMetaProductCount: settings?.menuItems.filter((product) => product.enabled && product.metaProductRetailerId).length ?? 0,
          });
        }
        const activeApiKey = await configuration?.getOpenAiApiKey() ?? apiKey ?? process.env.OPENAI_API_KEY;
        if (!activeApiKey) throw new Error('Configure the OpenAI API key in the admin settings');
        const toolSettings = settings?.tools ?? {
          send_catalog_image: Boolean(sendCatalogImage),
          create_customer_order: Boolean(createOrder),
          request_human_handoff: true as const,
        };

        // Mark the customer's message as read and show typing only when we can answer it.
        const thinkingConfirmed = await onThinking?.(message);
        if (thinkingConfirmed === false) {
          trace.add({ event: 'whatsapp.presence', level: 'WARNING', summary: 'Meta no confirmó leído o escribiendo' });
        }
        let handoffRequested = false;
        const contextResetAfterRowId = job
          ? job.contextResetAfterRowId
          : (await db.agentThread.findUnique({
              where: { threadKey: conversationKey(identity) },
              select: { contextResetAfterRowId: true },
            }))?.contextResetAfterRowId ?? null;
        const rowIdFilter = {
          ...(contextResetAfterRowId === null
            ? {}
            : { gt: contextResetAfterRowId }),
          ...(job === undefined ? {} : { lte: job.contextThroughRowId }),
        };

        const rows = await db.whatsAppMessage.findMany({
            where: {
              ...conversationFilter(identity),
              ...(Object.keys(rowIdFilter).length === 0 ? {} : { rowId: rowIdFilter }),
            },
            orderBy: { rowId: 'desc' },
            take: maxHistoryMessages,
            select: { rowId: true, origin: true, type: true, payload: true },
          });

        const history = rows.reverse().flatMap((row) => {
          const payload = asJsonObject(row.payload as JsonValue);
          const text = payload && textFromPayload(payload);
          if (!text) return [];
          return [{ role: row.origin === 'CUSTOMER' ? 'user' as const : 'assistant' as const, content: text }];
        });

        if (markConversationPersonal && history.length > 0) {
          const classifierStartedAt = Date.now();
          let personalClassification: { confidence: number | null; isPersonal: boolean } | undefined;
          trace.add({ event: 'personal_intent.check', level: 'INFO', summary: 'Evaluando si la conversación es personal', details: { historyMessages: history.length } });
          try {
            const classificationResponse = await fetch('https://api.openai.com/v1/responses', {
              method: 'POST',
              signal,
              headers: { Authorization: `Bearer ${activeApiKey}`, 'Content-Type': 'application/json' },
              body: JSON.stringify({
                model: settings?.model ?? model,
                reasoning: { effort: 'none' },
                max_output_tokens: 100,
                store: false,
                instructions: 'Clasifica la intención del mensaje más reciente usando los mensajes anteriores como contexto. PERSONAL incluye conversaciones privadas/sociales/familiares y mensajes de personas que claramente no escriben como clientes de la pastelería: preguntar si estás en casa, invitar a salir, hablar de familia/planes personales, “soy la maestra de Melany”, o proveedores que ofrecen insumos/productos al negocio (por ejemplo, alguien que ofrece fresas para el viernes). BUSINESS solo cuando la persona busca comprar, cotizar, consultar disponibilidad, menú, horario, ubicación, pedido o soporte de Mi Dulce Tentación. Un saludo por sí solo es ambiguo y debe ser BUSINESS; no infieras por el tono familiar ni por usar “vos”. Si existe duda razonable, elige BUSINESS. Responde únicamente JSON válido: {"intent":"PERSONAL"|"BUSINESS","confidence":0.0}. Solo usa PERSONAL con confianza >= 0.9.',
                input: [...history, { role: 'user', content: `Mensaje entrante actual a clasificar: ${currentText}` }],
              }),
            });
            if (!classificationResponse.ok) throw new Error(`OpenAI intent classifier returned HTTP ${classificationResponse.status}`);
            const classificationResult = await classificationResponse.json() as OpenAIResponse;
            const classificationText = classificationResult.output
              ?.filter((item) => item.type === 'message')
              .flatMap((item) => item.content ?? [])
              .filter((item) => item.type === 'output_text' && typeof item.text === 'string')
              .map((item) => item.text)
              .join('') ?? '';
            const parsedClassification = JSON.parse(classificationText.match(/\{[\s\S]*\}/)?.[0] ?? '{}') as { intent?: unknown; confidence?: unknown };
            const isPersonal = parsedClassification.intent === 'PERSONAL' && typeof parsedClassification.confidence === 'number' && parsedClassification.confidence >= 0.9;
            personalClassification = { isPersonal, confidence: typeof parsedClassification.confidence === 'number' ? parsedClassification.confidence : null };
            trace.add({
              event: 'personal_intent.result', level: 'INFO',
              summary: isPersonal ? 'Se detectó una conversación personal' : 'La conversación continúa con el agente',
              details: { intent: isPersonal ? 'PERSONAL' : 'BUSINESS', confidence: parsedClassification.confidence ?? null, durationMs: Date.now() - classifierStartedAt },
            });
          } catch (error) {
            trace.add({
              event: 'personal_intent.error', level: 'WARNING',
              summary: 'No se pudo clasificar la intención; continúa el flujo normal del agente',
              details: { message: error instanceof Error ? error.message.slice(0, 180) : 'Error desconocido' },
            });
          }
          if (personalClassification?.isPersonal) {
            await markConversationPersonal(identity);
            trace.add({ event: 'agent.disabled_personal', level: 'WARNING', summary: 'Conversación movida a Personal / Familiar y agente desactivado permanentemente' });
            return;
          }
        }

        const promptCapabilities = {
          sendCatalogImage: Boolean(toolSettings.send_catalog_image && sendCatalogImage),
          sendProductImage: Boolean(sendProductImage && settings?.menuItems.some((product) => product.enabled && product.mediaUrls?.length)),
          sendMetaCatalogProduct: Boolean(sendMetaCatalogProduct && settings?.menuItems.some((product) => product.enabled && product.metaProductRetailerId)),
          createOrder: Boolean(toolSettings.create_customer_order && createOrder),
          managePipeline: Boolean(movePipeline),
        };
        const instructions = buildAgentInstructions(settings, promptCapabilities, paymentDetails);
        trace.add({
          event: 'agent.context_loaded', level: 'INFO', summary: 'Contexto y capacidades cargados',
          details: {
            model: settings?.model ?? model,
            historyMessages: history.length,
            linkedMetaProducts: settings?.menuItems.filter((product) => product.enabled && product.metaProductRetailerId).length ?? 0,
            customTools: settings?.customTools.filter((tool) => tool.enabled).length ?? 0,
          },
        });

        let input: unknown[] = history;
        const maxToolRounds = 3;
        for (let round = 0; round <= maxToolRounds; round += 1) {
          const requestStartedAt = Date.now();
          trace.add({ event: 'model.request', level: 'INFO', summary: 'Solicitud enviada a OpenAI', details: { round: round + 1 } });
          const response = await fetch('https://api.openai.com/v1/responses', {
            method: 'POST',
            signal,
            headers: {
              Authorization: `Bearer ${activeApiKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              model: settings?.model ?? model,
              reasoning: { effort: 'none' },
              max_output_tokens: 500,
              store: false,
              instructions,
              input,
              ...((toolSettings.send_catalog_image && sendCatalogImage) || (sendProductImage && settings?.menuItems.some((product) => product.enabled && product.mediaUrls?.length)) || (sendMetaCatalogProduct && settings?.menuItems.some((product) => product.enabled && product.metaProductRetailerId)) || (toolSettings.create_customer_order && createOrder) || toolSettings.request_human_handoff || movePipeline || settings?.customTools.some((tool) => tool.enabled) ? {
                tools: [
                  ...(toolSettings.send_catalog_image && sendCatalogImage ? [catalogImageTool] : []),
                  ...(sendProductImage && settings?.menuItems.some((product) => product.enabled && product.mediaUrls?.length) ? [productImageTool(settings.menuItems)] : []),
                  ...(sendMetaCatalogProduct && settings?.menuItems.some((product) => product.enabled && product.metaProductRetailerId) ? [metaCatalogProductTool(settings.menuItems)] : []),
                  ...(toolSettings.create_customer_order && createOrder ? [customerOrderTool(settings?.menuItems ?? defaultAgentMenu)] : []),
                  ...(toolSettings.request_human_handoff ? [humanHandoffTool] : []),
                ...(movePipeline ? [moveConversationPipelineTool] : []),
                  ...(settings?.customTools.filter((tool) => tool.enabled).map(customToolFunction) ?? []),
                ],
                tool_choice: toolSettings.send_catalog_image && sendCatalogImage && round === 0 && shouldSendCatalogImage(currentText)
                  ? { type: 'function', name: 'send_catalog_image' }
                  : 'auto',
                parallel_tool_calls: false,
              } : {}),
            }),
          });

          if (!response.ok) {
            throw new Error(`OpenAI Responses API returned HTTP ${response.status}`);
          }

          const result = await response.json() as OpenAIResponse;
          const calls = result.output?.filter((item) => item.type === 'function_call') ?? [];
          trace.add({
            event: 'model.response', level: 'INFO', summary: 'Respuesta recibida de OpenAI',
            details: { round: round + 1, durationMs: Date.now() - requestStartedAt, toolCalls: calls.length },
          });
          if (calls.length === 0) {
            const reply = result.output
              ?.filter((item) => item.type === 'message')
              .flatMap((item) => item.content ?? [])
              .filter((item) => item.type === 'output_text' && typeof item.text === 'string')
              .map((item) => item.text)
              .join('\n')
              .trim();
            if (!reply) throw new Error('OpenAI returned an empty response');
            trace.add({
              event: 'agent.decision', level: 'INFO', summary: handoffRequested ? 'Respuesta preparada con transferencia a una persona' : 'Respuesta preparada sin herramientas',
              details: { round: round + 1, replyLength: reply.length, handoffRequested },
            });
            return handoffRequested ? { text: reply, pauseThreadAfterReply: true } : reply;
          }

          if (round === maxToolRounds || !job) {
            throw new Error('OpenAI requested an unavailable or excessive tool call');
          }

          const outputs: Array<{ type: 'function_call_output'; call_id: string; output: string }> = [];
          for (const call of calls) {
            if (!call.call_id) {
              throw new Error('OpenAI requested an unknown agent tool');
            }
            const toolName = call.name ?? 'unknown';
            const args = call.arguments ? JSON.parse(call.arguments) as unknown : {};
            trace.add({
              event: 'tool.call', level: 'INFO', summary: `La IA solicitó ${toolName}`,
              details: { tool: toolName, ...safeToolArguments(toolName, args) },
            });
            if (call.name === 'send_catalog_image' && toolSettings.send_catalog_image && sendCatalogImage) {
              if (typeof args !== 'object' || args === null || Array.isArray(args) || Object.keys(args).length !== 0) {
                throw new Error('OpenAI returned invalid send_catalog_image arguments');
              }
              const result = await sendCatalogImage(
                job,
                signal,
                shouldSendCatalogImage(currentText),
                settings?.menuImageUrl ?? process.env.AGENT_MENU_IMAGE_URL ?? '',
              );
              recordToolOutcome(trace, toolName, result);
            if (imageSendNeedsHandoff(result)) {
              trace.add({ event: 'agent.handoff', level: 'WARNING', summary: 'No se confirmó el envío de la imagen del menú; se transfiere al equipo' });
              return { text: 'Ahorita te mando la foto 😊', pauseThreadAfterReply: true };
            }
              outputs.push({ type: 'function_call_output', call_id: call.call_id, output: JSON.stringify(result) });
              continue;
            }
            if (call.name === 'send_product_image' && sendProductImage) {
              if (typeof args !== 'object' || args === null || Array.isArray(args) || typeof (args as { product_code?: unknown }).product_code !== 'string') {
                throw new Error('OpenAI returned invalid send_product_image arguments');
              }
              const result = await sendProductImage(job, (args as { product_code: string }).product_code, settings?.menuItems ?? defaultAgentMenu, signal);
              recordToolOutcome(trace, toolName, result);
            if (imageSendNeedsHandoff(result)) {
              trace.add({ event: 'agent.handoff', level: 'WARNING', summary: 'No se confirmó el envío de la imagen del producto; se transfiere al equipo' });
              return { text: 'Ahorita te mando la foto 😊', pauseThreadAfterReply: true };
            }
              outputs.push({ type: 'function_call_output', call_id: call.call_id, output: JSON.stringify(result) });
              continue;
            }
            if (call.name === 'send_meta_catalog_product' && sendMetaCatalogProduct) {
              if (typeof args !== 'object' || args === null || Array.isArray(args) || typeof (args as { product_code?: unknown }).product_code !== 'string') {
                throw new Error('OpenAI returned invalid send_meta_catalog_product arguments');
              }
              const menu = settings?.menuItems ?? defaultAgentMenu;
              const selectedCode = (args as { product_code: string }).product_code;
              const productCode = resolveExplicitMetaProductCode(currentText, selectedCode, menu);
              if (productCode !== selectedCode) {
                console.info('Agent Meta product selection aligned with the customer request', {
                  jobId: String(job.id), selectedCode, resolvedCode: productCode,
                });
              }
              const result = await sendMetaCatalogProduct(job, productCode, menu, signal);
              recordToolOutcome(trace, toolName, result);
            if (imageSendNeedsHandoff(result)) {
              trace.add({
                event: 'agent.handoff', level: 'WARNING',
                summary: 'No se confirmó el envío del producto de Meta; se transfiere al equipo',
                details: {
                  productCode,
                  ...(typeof result === 'object' && result !== null && 'providerCode' in result ? { providerCode: result.providerCode ?? null } : {}),
                },
              });
              return { text: 'Ahorita te mando la foto 😊', pauseThreadAfterReply: true };
            }
              outputs.push({ type: 'function_call_output', call_id: call.call_id, output: JSON.stringify(result) });
              continue;
            }
            if (call.name === 'create_customer_order' && toolSettings.create_customer_order && createOrder) {
              const result = await createOrder(job, args as CreateOrderInput, settings?.menuItems ?? defaultAgentMenu);
              if (result.status === 'handoff') handoffRequested = true;
              recordToolOutcome(trace, toolName, result);
              outputs.push({ type: 'function_call_output', call_id: call.call_id, output: JSON.stringify(result) });
              continue;
            }
            if (call.name === 'request_human_handoff' && toolSettings.request_human_handoff) {
              if (typeof args !== 'object' || args === null || Array.isArray(args)) {
                throw new Error('OpenAI returned invalid handoff arguments');
              }
              const { reason, summary } = args as { reason?: unknown; summary?: unknown };
              const validReasons = ['URGENT_ORDER', 'UNSUPPORTED_PRODUCT', 'OPERATOR_REQUESTED', 'BUSINESS_REVIEW'];
              if (typeof reason !== 'string' || !validReasons.includes(reason) || typeof summary !== 'string' || !summary.trim()) {
                throw new Error('OpenAI returned invalid handoff details');
              }
              await recordAgentHandoff(
                db,
                job,
                identity,
                reason as 'URGENT_ORDER' | 'UNSUPPORTED_PRODUCT' | 'OPERATOR_REQUESTED' | 'BUSINESS_REVIEW',
                { summary: summary.slice(0, 2_000) },
              );
              handoffRequested = true;
              const result = { status: 'handoff_recorded' };
              recordToolOutcome(trace, toolName, result);
              outputs.push({ type: 'function_call_output', call_id: call.call_id, output: JSON.stringify(result) });
              continue;
            }
          if (call.name === 'move_conversation_pipeline' && movePipeline) {
            if (typeof args !== 'object' || args === null || Array.isArray(args)) {
              throw new Error('OpenAI returned invalid conversation pipeline arguments');
            }
            const value = args as { stage?: unknown; lost_reason?: unknown; note?: unknown };
            const validStages: PipelineStage[] = ['IN_PROGRESS', 'QUOTED', 'WAITING_CUSTOMER', 'ORDER_DRAFT', 'LOST'];
            const validReasons: PipelineLostReason[] = ['NO_RESPONSE', 'PRICE', 'DATE_UNAVAILABLE', 'BOUGHT_ELSEWHERE', 'NOT_INTERESTED', 'OTHER'];
            if (!identity || typeof value.stage !== 'string' || !validStages.includes(value.stage as PipelineStage) ||
                (value.lost_reason !== null && (typeof value.lost_reason !== 'string' || !validReasons.includes(value.lost_reason as PipelineLostReason))) ||
                (value.note !== null && (typeof value.note !== 'string' || value.note.length > 500))) {
              throw new Error('OpenAI returned invalid conversation pipeline details');
            }
            const result = await movePipeline(identity, {
              actor: 'AGENT',
              stage: value.stage as PipelineStage,
              lostReason: value.lost_reason as PipelineLostReason | null,
              note: value.note as string | null,
            });
            recordToolOutcome(trace, toolName, result);
            outputs.push({ type: 'function_call_output', call_id: call.call_id, output: JSON.stringify(result) });
            continue;
          }
            const customTool = settings?.customTools.find((tool) => tool.enabled && tool.name === call.name);
            if (customTool) {
              const result = await executeCustomTool(job, customTool, args, signal);
              recordToolOutcome(trace, toolName, result);
              outputs.push({ type: 'function_call_output', call_id: call.call_id, output: JSON.stringify(result) });
              continue;
            }
            throw new Error('OpenAI requested an unavailable agent tool');
          }
          input = [...input, ...(result.output ?? []), ...outputs];
        }

        throw new Error('OpenAI tool handling did not produce a final reply');
      } catch (error) {
        trace.add({
          event: 'agent.error', level: 'ERROR', summary: error instanceof Error ? error.message.slice(0, 500) : 'Error desconocido al procesar el mensaje',
          details: { errorName: error instanceof Error ? error.name : 'UnknownError' },
        });
        throw error;
      } finally {
        trace.flush();
      }
    },
  };
}
