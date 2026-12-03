import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Prisma, PrismaClient } from '../../generated/prisma/client.ts';
import { menuFromJson, validateAgentMenu, type AgentMenuProduct } from './agent-menu.ts';

const configurationId = 'primary';
const maximumInstructionsCharacters = 20_000;
const maximumKnowledgeCharacters = 60_000;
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
  knowledge: string;
  menuImageUrl: string | null;
  menuItems: AgentMenuProduct[];
  tools: AgentToolSettings;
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

export async function loadLegacyAgentKnowledge() {
  const configuredPath = process.env.AGENT_KNOWLEDGE_PATH;
  const candidates = configuredPath
    ? [resolve(configuredPath)]
    : [resolve('negocio.md'), resolve('dist/negocio.md')];

  for (const path of candidates) {
    try {
      const content = await readFile(path, 'utf8');
      if (content.trim() && content.length <= maximumKnowledgeCharacters) return content;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  throw new Error(`Unable to load initial agent knowledge from ${candidates.join(' or ')}`);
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
  knowledge: string;
  menuImageUrl: string | null;
  menuItems: Prisma.JsonValue | null;
  tools: Prisma.JsonValue;
  updatedBy: string | null;
  updatedAt: Date;
}): AgentConfiguration {
  return {
    version: row.version,
    model: row.model,
    instructions: row.instructions,
    knowledge: row.knowledge,
    menuImageUrl: row.menuImageUrl,
    menuItems: menuFromJson(row.menuItems),
    tools: toolsFromJson(row.tools),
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
    validateAgentMenu(value.menuItems);
  } catch (error) {
    throw new AgentConfigurationValidationError(error instanceof Error ? error.message : 'El menú no es válido');
  }
  if (typeof value.tools.send_catalog_image !== 'boolean' || typeof value.tools.create_customer_order !== 'boolean' ||
      value.tools.request_human_handoff !== true) {
    throw new AgentConfigurationValidationError('La configuración de herramientas no es válida');
  }
  return value;
}

export function createAgentConfigurationStore(db: PrismaClient, defaults: () => Promise<AgentConfigurationDefaults>) {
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
            tools: initial.tools as unknown as Prisma.InputJsonObject,
          },
        });
        await tx.agentConfigurationRevision.create({
          data: {
            configId: configurationId,
            version: created.version,
            model: created.model,
            instructions: created.instructions,
            knowledge: created.knowledge,
            menuImageUrl: created.menuImageUrl,
            menuItems: initial.menuItems as unknown as Prisma.InputJsonValue,
            tools: initial.tools as unknown as Prisma.InputJsonObject,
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
          tools: data.tools as unknown as Prisma.InputJsonObject,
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
          knowledge: published.knowledge,
          menuImageUrl: published.menuImageUrl,
          menuItems: published.menuItems as Prisma.InputJsonValue,
          tools: published.tools as Prisma.InputJsonObject,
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
          knowledge: revision.knowledge,
          menuImageUrl: revision.menuImageUrl,
          menuItems: menuFromJson(revision.menuItems) as unknown as Prisma.InputJsonValue,
          tools: revision.tools as Prisma.InputJsonObject,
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
          knowledge: restored.knowledge,
          menuImageUrl: restored.menuImageUrl,
          menuItems: restored.menuItems as Prisma.InputJsonValue,
          tools: restored.tools as Prisma.InputJsonObject,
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

  return { get, publish, restore, history };
}

export type AgentConfigurationStore = ReturnType<typeof createAgentConfigurationStore>;
