import type { Prisma, PrismaClient } from '../../generated/prisma/client.ts';
import { decryptSecret, encryptSecret } from './encrypted-secret.ts';
import { menuCategoriesFromJson, menuFromJson, validateAgentMenu, validateAgentMenuCategories, type AgentMenuProduct } from './agent-menu.ts';
import { customToolsFromJson, validateAgentCustomTools, type AgentCustomTool } from './agent-tools.ts';

const configurationId = 'primary';
const maximumInstructionsCharacters = 20_000;
const maximumOperationalRulesCharacters = 30_000;
const maximumKnowledgeCharacters = 60_000;
export const defaultAgentKnowledge = 'Configura la información y políticas del negocio desde la sección Agente del CRM. Los productos, categorías, precios e imagen oficial se administran por separado en Productos.';
export const defaultAgentOperationalRules = [
  'Urgencias y preparación: pasteles normales requieren al menos 4 horas. Para solicitudes dentro de ese plazo, consulta al personal si hay uno listo; no rechaces ni prometas disponibilidad. Fresas con crema de 7, 12 o 16 oz, frappés y malteadas pueden prepararse al momento.',
  'Fotos de pasteles: la fotografía comestible se puede agregar a cualquier tamaño del catálogo por Q30 y requiere al menos 2 días. Confirma que sí se puede y pide al cliente que envíe la imagen cuando quiera. Si necesita el pastel antes, ofrece consultar si se puede usar una foto no comestible; no inventes el plazo ni el precio y transfiere al personal para confirmarlos.',
  'Pedidos: para pasteles cuadrados de 35–45 y 50–100 porciones, confirma con el personal el recargo del pan de chocolate antes de cotizarlo. Transfiere cuando el precio, disponibilidad, entrega o política no estén confirmados. El takeover humano pausa las respuestas automáticas. Para completar una compra, recopila nombre, productos y cantidades, personalización, fecha y hora de recogida, y notas necesarias; no ofrezcas domicilio. Presenta el resumen y espera aceptación explícita antes de registrar. Usa la hora de Guatemala. Si el pedido queda pendiente de anticipo, informa que no está agendado todavía.',
  'Menú y fotos: envía el menú cuando el cliente lo solicite. Si pide una foto de un producto, identifica el producto solo con lo que dice su mensaje más reciente; si el nombre, forma o tamaño coincide con más de un producto, pregunta cuál quiere. Nunca asegures que una imagen fue enviada si la herramienta no devuelve status="sent"; si falla o el resultado es incierto, explica qué pasó y ofrece ayuda del personal.',
  'Transferencia: usa la herramienta de transferencia para pedidos de pastel dentro de 4 horas, productos o diseños inciertos, solicitudes de domicilio, reclamos, cambios, pagos no verificables o cuando el cliente pida hablar con una persona. La transferencia pausa las respuestas automáticas.',
  'Pipeline: actualiza la etapa interna solo cuando haya un avance claro: IN_PROGRESS al iniciar una atención sustantiva, QUOTED tras una cotización concreta, WAITING_CUSTOMER cuando falte la decisión del cliente, ORDER_DRAFT al guardar un pedido aceptado y LOST solo ante rechazo o abandono explícito. Nunca marques WON; eso lo confirma el equipo.',
  'Clasificación Personal / Familiar: marca una conversación como personal solo si el mensaje más reciente y su contexto muestran claramente una conversación privada, familiar o social, o un proveedor que ofrece productos al negocio. Las consultas de compra, cotización, disponibilidad, menú, horario, ubicación, pedidos o soporte son conversaciones de negocio. Si hay duda, conserva la atención del agente.',
].join('\n\n');
export const defaultAgentToolSettings: AgentToolSettings = {
  send_catalog_image: true,
  create_customer_order: true,
  request_human_handoff: true,
};

export interface AgentToolSettings {
  send_catalog_image: boolean;
  create_customer_order: boolean;
  request_human_handoff: true;
}

export interface AgentConfigurationData {
  model: string;
  instructions: string;
  operationalRules: string;
  knowledge: string;
  menuImageUrl: string | null;
  menuItems: AgentMenuProduct[];
  menuCategories: string[];
  tools: AgentToolSettings;
  customTools: AgentCustomTool[];
}

export interface AgentConfiguration extends AgentConfigurationData {
  version: number;
  updatedBy: string | null;
  updatedAt: Date;
}

export interface AgentConfigurationDefaults extends AgentConfigurationData {}

export class AgentConfigurationConflictError extends Error {
  constructor() {
    super('Agent configuration changed since it was loaded');
    this.name = 'AgentConfigurationConflictError';
  }
}

export class AgentConfigurationValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AgentConfigurationValidationError';
  }
}

function toolsFromJson(value: Prisma.JsonValue): AgentToolSettings {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Stored agent tool settings are invalid');
  }
  const settings = value as Record<string, Prisma.JsonValue>;
  if (typeof settings.send_catalog_image !== 'boolean' || typeof settings.create_customer_order !== 'boolean' ||
      settings.request_human_handoff !== true) {
    throw new Error('Stored agent tool settings are invalid');
  }
  return {
    send_catalog_image: settings.send_catalog_image,
    create_customer_order: settings.create_customer_order,
    request_human_handoff: true,
  };
}

function snapshot(row: {
  version: number;
  model: string;
  instructions: string;
  operationalRules: string;
  knowledge: string;
  menuImageUrl: string | null;
  menuItems: Prisma.JsonValue | null;
  menuCategories: Prisma.JsonValue | null;
  tools: Prisma.JsonValue;
  customTools: Prisma.JsonValue | null;
  updatedBy: string | null;
  updatedAt: Date;
}): AgentConfiguration {
  const menuItems = menuFromJson(row.menuItems);
  return {
    version: row.version,
    model: row.model,
    instructions: row.instructions,
    operationalRules: row.operationalRules,
    knowledge: row.knowledge,
    menuImageUrl: row.menuImageUrl,
    menuItems,
    menuCategories: menuCategoriesFromJson(row.menuCategories, menuItems),
    tools: toolsFromJson(row.tools),
    customTools: customToolsFromJson(row.customTools),
    updatedBy: row.updatedBy,
    updatedAt: row.updatedAt,
  };
}

function validateConfiguration(value: AgentConfigurationData): AgentConfigurationData {
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/.test(value.model)) {
    throw new AgentConfigurationValidationError('El identificador del modelo no es válido');
  }
  if (value.instructions.length > maximumInstructionsCharacters) {
    throw new AgentConfigurationValidationError(`Las instrucciones no pueden superar ${maximumInstructionsCharacters} caracteres`);
  }
  if (value.operationalRules.length > maximumOperationalRulesCharacters) {
    throw new AgentConfigurationValidationError(`Las reglas operativas no pueden superar ${maximumOperationalRulesCharacters} caracteres`);
  }
  if (!value.knowledge.trim() || value.knowledge.length > maximumKnowledgeCharacters) {
    throw new AgentConfigurationValidationError(`El conocimiento debe tener texto y no superar ${maximumKnowledgeCharacters} caracteres`);
  }
  if (value.menuImageUrl !== null) {
    try {
      if (new URL(value.menuImageUrl).protocol !== 'https:') throw new Error();
    } catch {
      throw new AgentConfigurationValidationError('La URL del menú debe ser HTTPS o quedar vacía');
    }
  }
  try {
    const products = validateAgentMenu(value.menuItems);
    const categories = validateAgentMenuCategories(value.menuCategories, products);
    validateAgentMenu(products, categories);
    validateAgentCustomTools(value.customTools);
  } catch (error) {
    throw new AgentConfigurationValidationError(error instanceof Error ? error.message : 'El menú no es válido');
  }
  if (typeof value.tools.send_catalog_image !== 'boolean' || typeof value.tools.create_customer_order !== 'boolean' ||
      value.tools.request_human_handoff !== true) {
    throw new AgentConfigurationValidationError('La configuración de herramientas no es válida');
  }
  return value;
}

export function createAgentConfigurationStore(
  db: PrismaClient,
  defaults: () => Promise<AgentConfigurationDefaults>,
  secretEncryptionKey = process.env.AGENT_SECRETS_ENCRYPTION_KEY,
) {
  async function get() {
    const current = await db.agentConfiguration.findUnique({ where: { id: configurationId } });
    if (current) return snapshot(current);

    const initial = validateConfiguration(await defaults());
    try {
      return await db.$transaction(async (tx) => {
        const created = await tx.agentConfiguration.create({
          data: {
            id: configurationId,
            version: 1,
            ...initial,
            menuItems: initial.menuItems as unknown as Prisma.InputJsonValue,
            menuCategories: initial.menuCategories as unknown as Prisma.InputJsonValue,
            tools: initial.tools as unknown as Prisma.InputJsonObject,
            customTools: initial.customTools as unknown as Prisma.InputJsonValue,
          },
        });
        await tx.agentConfigurationRevision.create({
          data: {
            configId: configurationId,
            version: created.version,
            model: created.model,
            instructions: created.instructions,
            operationalRules: created.operationalRules,
            knowledge: created.knowledge,
            menuImageUrl: created.menuImageUrl,
            menuItems: initial.menuItems as unknown as Prisma.InputJsonValue,
            menuCategories: initial.menuCategories as unknown as Prisma.InputJsonValue,
            tools: initial.tools as unknown as Prisma.InputJsonObject,
            customTools: initial.customTools as unknown as Prisma.InputJsonValue,
            updatedBy: created.updatedBy,
          },
        });
        return snapshot(created);
      });
    } catch (error) {
      const raced = await db.agentConfiguration.findUnique({ where: { id: configurationId } });
      if (raced) return snapshot(raced);
      throw error;
    }
  }

  async function publish(expectedVersion: number, input: AgentConfigurationData, updatedBy: string) {
    const data = validateConfiguration(input);
    return db.$transaction(async (tx) => {
      const nextVersion = expectedVersion + 1;
      const result = await tx.agentConfiguration.updateMany({
        where: { id: configurationId, version: expectedVersion },
        data: {
          ...data,
          menuItems: data.menuItems as unknown as Prisma.InputJsonValue,
          menuCategories: data.menuCategories as unknown as Prisma.InputJsonValue,
          tools: data.tools as unknown as Prisma.InputJsonObject,
          customTools: data.customTools as unknown as Prisma.InputJsonValue,
          version: nextVersion,
          updatedBy,
        },
      });
      if (result.count !== 1) throw new AgentConfigurationConflictError();

      const published = await tx.agentConfiguration.findUniqueOrThrow({ where: { id: configurationId } });
      await tx.agentConfigurationRevision.create({
        data: {
          configId: configurationId,
          version: published.version,
          model: published.model,
          instructions: published.instructions,
          operationalRules: published.operationalRules,
          knowledge: published.knowledge,
          menuImageUrl: published.menuImageUrl,
          menuItems: published.menuItems as Prisma.InputJsonValue,
          menuCategories: published.menuCategories as Prisma.InputJsonValue,
          tools: published.tools as Prisma.InputJsonObject,
          customTools: published.customTools as Prisma.InputJsonValue,
          updatedBy,
        },
      });
      return snapshot(published);
    });
  }

  async function restore(version: number, expectedVersion: number, updatedBy: string) {
    return db.$transaction(async (tx) => {
      const revision = await tx.agentConfigurationRevision.findUnique({
        where: { configId_version: { configId: configurationId, version } },
      });
      if (!revision) return undefined;
      const result = await tx.agentConfiguration.updateMany({
        where: { id: configurationId, version: expectedVersion },
        data: {
          model: revision.model,
          instructions: revision.instructions,
          operationalRules: revision.operationalRules,
          knowledge: revision.knowledge,
          menuImageUrl: revision.menuImageUrl,
          menuItems: menuFromJson(revision.menuItems) as unknown as Prisma.InputJsonValue,
          menuCategories: menuCategoriesFromJson(revision.menuCategories, menuFromJson(revision.menuItems)) as unknown as Prisma.InputJsonValue,
          tools: revision.tools as Prisma.InputJsonObject,
          customTools: customToolsFromJson(revision.customTools) as unknown as Prisma.InputJsonValue,
          version: expectedVersion + 1,
          updatedBy,
        },
      });
      if (result.count !== 1) throw new AgentConfigurationConflictError();

      const restored = await tx.agentConfiguration.findUniqueOrThrow({ where: { id: configurationId } });
      await tx.agentConfigurationRevision.create({
        data: {
          configId: configurationId,
          version: restored.version,
          model: restored.model,
          instructions: restored.instructions,
          operationalRules: restored.operationalRules,
          knowledge: restored.knowledge,
          menuImageUrl: restored.menuImageUrl,
          menuItems: restored.menuItems as Prisma.InputJsonValue,
          menuCategories: restored.menuCategories as Prisma.InputJsonValue,
          tools: restored.tools as Prisma.InputJsonObject,
          customTools: restored.customTools as Prisma.InputJsonValue,
          updatedBy,
        },
      });
      return snapshot(restored);
    });
  }

  async function history() {
    const revisions = await db.agentConfigurationRevision.findMany({
      where: { configId: configurationId },
      orderBy: { version: 'desc' },
      take: 30,
      select: { version: true, model: true, updatedBy: true, createdAt: true },
    });
    return revisions;
  }

  async function hasOpenAiApiKey() {
    const row = await db.agentConfiguration.findUnique({
      where: { id: configurationId },
      select: { openAiApiKeyEncrypted: true },
    });
    return Boolean(row?.openAiApiKeyEncrypted);
  }

  async function getOpenAiApiKey() {
    const row = await db.agentConfiguration.findUnique({
      where: { id: configurationId },
      select: { openAiApiKeyEncrypted: true },
    });
    return row?.openAiApiKeyEncrypted ? decryptSecret(row.openAiApiKeyEncrypted, secretEncryptionKey) : undefined;
  }

  async function setOpenAiApiKey(value: string) {
    if (!/^sk-[A-Za-z0-9_-]{17,497}$/.test(value)) {
      throw new AgentConfigurationValidationError('La API key de OpenAI no tiene un formato válido');
    }
    await get();
    const encrypted = encryptSecret(value, secretEncryptionKey);
    await db.agentConfiguration.update({
      where: { id: configurationId },
      data: { openAiApiKeyEncrypted: encrypted },
    });
  }

  async function clearOpenAiApiKey() {
    await db.agentConfiguration.updateMany({
      where: { id: configurationId },
      data: { openAiApiKeyEncrypted: null },
    });
  }

  return { get, publish, restore, history, validate: validateConfiguration, hasOpenAiApiKey, getOpenAiApiKey, setOpenAiApiKey, clearOpenAiApiKey };
}

export type AgentConfigurationStore = ReturnType<typeof createAgentConfigurationStore>;
