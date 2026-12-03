import type { Prisma } from '../../generated/prisma/client.ts';

export type AgentToolParameterType = 'string' | 'number' | 'integer' | 'boolean' | 'enum';

export interface AgentToolParameter {
  name: string;
  type: AgentToolParameterType;
  description: string;
  required: boolean;
  enumValues: string[];
}

export interface AgentSendMessageAction {
  type: 'send_message';
  textTemplate: string;
}

export interface AgentSendImageAction {
  type: 'send_image';
  imageUrlTemplate: string;
}

export interface AgentSendMessageWithImageAction {
  type: 'send_message_with_image';
  imageUrlTemplate: string;
  captionTemplate: string;
}

export interface AgentHttpRequestAction {
  type: 'http_request';
  method: 'GET' | 'POST' | 'PUT' | 'PATCH';
  url: string;
  headers: Array<{ name: string; value: string }>;
  bodyTemplate: string | null;
}

export type AgentCustomToolAction = AgentSendMessageAction | AgentSendImageAction | AgentSendMessageWithImageAction | AgentHttpRequestAction;

export interface AgentCustomTool {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  parameters: AgentToolParameter[];
  action: AgentCustomToolAction;
}

export const defaultAgentCustomTools: AgentCustomTool[] = [];
const toolNamePattern = /^[a-z][a-z0-9_]{1,63}$/;
const parameterNamePattern = /^[a-z][a-z0-9_]{0,63}$/;
const placeholderPattern = /\{\{([a-z][a-z0-9_]*)\}\}/g;
const reservedNames = new Set(['send_catalog_image', 'create_customer_order', 'request_human_handoff']);

export const agentCustomToolsSchema = {
  type: 'array',
  maxItems: 25,
  items: {
    type: 'object',
    required: ['id', 'name', 'description', 'enabled', 'parameters', 'action'],
    properties: {
      id: { type: 'string', pattern: '^[a-z0-9_-]{1,32}$' },
      name: { type: 'string', pattern: '^[a-z][a-z0-9_]{1,63}$' },
      description: { type: 'string', minLength: 8, maxLength: 500 },
      enabled: { type: 'boolean' },
      parameters: {
        type: 'array', maxItems: 16,
        items: {
          type: 'object', required: ['name', 'type', 'description', 'required', 'enumValues'],
          properties: {
            name: { type: 'string', pattern: '^[a-z][a-z0-9_]{0,63}$' },
            type: { type: 'string', enum: ['string', 'number', 'integer', 'boolean', 'enum'] },
            description: { type: 'string', minLength: 3, maxLength: 300 },
            required: { type: 'boolean' },
            enumValues: { type: 'array', maxItems: 50, items: { type: 'string', maxLength: 120 } },
          }, additionalProperties: false,
        },
      },
      action: {
        anyOf: [
          {
            type: 'object', required: ['type', 'textTemplate'],
            properties: { type: { type: 'string', enum: ['send_message'] }, textTemplate: { type: 'string', minLength: 1, maxLength: 4000 } }, additionalProperties: false,
          },
          {
            type: 'object', required: ['type', 'imageUrlTemplate'],
            properties: { type: { type: 'string', enum: ['send_image'] }, imageUrlTemplate: { type: 'string', minLength: 1, maxLength: 2048 } }, additionalProperties: false,
          },
          {
            type: 'object', required: ['type', 'imageUrlTemplate', 'captionTemplate'],
            properties: { type: { type: 'string', enum: ['send_message_with_image'] }, imageUrlTemplate: { type: 'string', minLength: 1, maxLength: 2048 }, captionTemplate: { type: 'string', minLength: 1, maxLength: 1000 } }, additionalProperties: false,
          },
          {
            type: 'object', required: ['type', 'method', 'url', 'headers', 'bodyTemplate'],
            properties: {
              type: { type: 'string', enum: ['http_request'] }, method: { type: 'string', enum: ['GET', 'POST', 'PUT', 'PATCH'] },
              url: { type: 'string', minLength: 1, maxLength: 2048 },
              headers: { type: 'array', maxItems: 10, items: { type: 'object', required: ['name', 'value'], properties: { name: { type: 'string', maxLength: 80 }, value: { type: 'string', maxLength: 1000 } }, additionalProperties: false } },
              bodyTemplate: { type: ['string', 'null'], maxLength: 8000 },
            }, additionalProperties: false,
          },
        ],
      },
    }, additionalProperties: false,
  },
} as const;

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function declaredPlaceholders(template: string, parameters: Set<string>, message: string) {
  for (const match of template.matchAll(placeholderPattern)) {
    assert(parameters.has(match[1]), message);
  }
}

export function validateAgentCustomTools(value: unknown, allowedHosts = process.env.AGENT_HTTP_ALLOWED_HOSTS ?? ''): AgentCustomTool[] {
  assert(Array.isArray(value) && value.length <= 25, 'Debe haber como máximo 25 herramientas personalizadas.');
  const names = new Set<string>();
  const ids = new Set<string>();
  const hosts = new Set(allowedHosts.split(',').map((host) => host.trim().toLowerCase()).filter(Boolean));

  for (const raw of value) {
    assert(typeof raw === 'object' && raw !== null && !Array.isArray(raw), 'La definición de herramienta no es válida.');
    const tool = raw as AgentCustomTool;
    assert(typeof tool.id === 'string' && /^[a-z0-9_-]{1,32}$/.test(tool.id), 'El identificador de herramienta no es válido.');
    assert(!ids.has(tool.id), 'Los identificadores de herramientas deben ser únicos.');
    ids.add(tool.id);
    assert(typeof tool.name === 'string' && toolNamePattern.test(tool.name) && !reservedNames.has(tool.name), 'Usa un nombre único en formato snake_case para la herramienta.');
    assert(!names.has(tool.name), 'Los nombres de herramientas deben ser únicos.');
    names.add(tool.name);
    assert(typeof tool.description === 'string' && tool.description.trim().length >= 8 && tool.description.length <= 500, 'La descripción de la herramienta debe tener entre 8 y 500 caracteres.');
    assert(typeof tool.enabled === 'boolean', 'Indica si la herramienta está activa.');
    assert(Array.isArray(tool.parameters) && tool.parameters.length <= 16, 'Cada herramienta admite hasta 16 parámetros.');
    const parameterNames = new Set<string>();
    for (const parameter of tool.parameters) {
      assert(typeof parameter === 'object' && parameter !== null, 'El parámetro no es válido.');
      assert(typeof parameter.name === 'string' && parameterNamePattern.test(parameter.name), 'El nombre del parámetro no es válido.');
      assert(!parameterNames.has(parameter.name), 'Los nombres de parámetros deben ser únicos.');
      parameterNames.add(parameter.name);
      assert(['string', 'number', 'integer', 'boolean', 'enum'].includes(parameter.type), 'El tipo del parámetro no es válido.');
      assert(typeof parameter.description === 'string' && parameter.description.trim().length >= 3 && parameter.description.length <= 300, 'Describe cada parámetro en 3 a 300 caracteres.');
      assert(typeof parameter.required === 'boolean', 'Indica si el parámetro es obligatorio.');
      assert(Array.isArray(parameter.enumValues) && parameter.enumValues.length <= 50 && parameter.enumValues.every((item) => typeof item === 'string' && item.length <= 120), 'Los valores de lista no son válidos.');
      assert(parameter.type === 'enum' ? parameter.enumValues.length > 0 : parameter.enumValues.length === 0, 'Los valores enumerados solo se usan con el tipo lista.');
    }

    assert(typeof tool.action === 'object' && tool.action !== null, 'Selecciona una acción para la herramienta.');
    if (tool.action.type === 'send_message') {
      assert(typeof tool.action.textTemplate === 'string' && tool.action.textTemplate.trim().length > 0 && tool.action.textTemplate.length <= 4000, 'El mensaje de salida debe tener entre 1 y 4000 caracteres.');
      declaredPlaceholders(tool.action.textTemplate, parameterNames, 'La plantilla del mensaje contiene un parámetro inexistente.');
      continue;
    }

    if (tool.action.type === 'send_image' || tool.action.type === 'send_message_with_image') {
      assert(typeof tool.action.imageUrlTemplate === 'string' && tool.action.imageUrlTemplate.length <= 2048, 'La URL de imagen no es válida.');
      declaredPlaceholders(tool.action.imageUrlTemplate, parameterNames, 'La URL de imagen contiene un parámetro no declarado.');
      let imageUrl: URL;
      try { imageUrl = new URL(tool.action.imageUrlTemplate.replace(placeholderPattern, 'placeholder')); }
      catch { throw new Error('La URL de imagen debe ser absoluta y válida.'); }
      assert(imageUrl.protocol === 'https:' && !imageUrl.username && !imageUrl.password, 'Las imágenes deben usar una URL HTTPS sin credenciales.');
      if (tool.action.type === 'send_message_with_image') {
        assert(typeof tool.action.captionTemplate === 'string' && tool.action.captionTemplate.trim().length > 0 && tool.action.captionTemplate.length <= 1000, 'El texto de la imagen debe tener entre 1 y 1000 caracteres.');
        declaredPlaceholders(tool.action.captionTemplate, parameterNames, 'El texto de la imagen contiene un parámetro inexistente.');
      }
      continue;
    }

    assert(tool.action.type === 'http_request', 'El tipo de acción no está soportado.');
    assert(['GET', 'POST', 'PUT', 'PATCH'].includes(tool.action.method), 'El método HTTP no está permitido.');
    assert(typeof tool.action.url === 'string' && tool.action.url.length <= 2048, 'La URL de la solicitud no es válida.');
    declaredPlaceholders(tool.action.url, parameterNames, 'La URL contiene un parámetro no declarado.');
    let url: URL;
    try { url = new URL(tool.action.url.replace(placeholderPattern, 'placeholder')); }
    catch { throw new Error('La URL debe ser absoluta y válida.'); }
    assert(url.protocol === 'https:' && !url.username && !url.password, 'Las solicitudes HTTP deben usar HTTPS y no incluir credenciales en la URL.');
    assert(hosts.has(url.hostname.toLowerCase()), `El dominio ${url.hostname} no está permitido. Añádelo a AGENT_HTTP_ALLOWED_HOSTS en el servidor y worker.`);
    assert(Array.isArray(tool.action.headers) && tool.action.headers.length <= 10, 'Se permiten hasta 10 headers por solicitud.');
    for (const header of tool.action.headers) {
      assert(/^[A-Za-z0-9-]{1,80}$/.test(header.name) && typeof header.value === 'string' && header.value.length <= 1000 && !/[\r\n]/.test(header.value), 'Hay un header HTTP no válido.');
      if (/(authorization|cookie|secret|token|api[-_]?key|credential|password)/i.test(header.name)) {
        assert(/^\{\{secret:[A-Z][A-Z0-9_]{1,99}\}\}$/.test(header.value), `El header ${header.name} debe usar una referencia {{secret:ENV_NAME}}.`);
      }
      const secretRef = /^\{\{secret:([A-Z][A-Z0-9_]{1,99})\}\}$/.exec(header.value);
      if (secretRef) assert(Boolean(process.env[secretRef[1]]) || process.env.NODE_ENV !== 'production', `La variable ${secretRef[1]} no está configurada en el entorno.`);
    }
    assert(tool.action.bodyTemplate === null || (typeof tool.action.bodyTemplate === 'string' && tool.action.bodyTemplate.length <= 8000), 'La plantilla del body supera el límite permitido.');
    if (tool.action.bodyTemplate !== null) {
      declaredPlaceholders(tool.action.bodyTemplate, parameterNames, 'El body contiene un parámetro no declarado.');
      assert(!/["']\{\{[a-z][a-z0-9_]*\}\}["']/.test(tool.action.bodyTemplate), 'Inserta los parámetros del body como valores JSON sin comillas.');
      try {
        JSON.parse(tool.action.bodyTemplate.replace(placeholderPattern, 'null'));
      } catch {
        throw new Error('El body debe ser JSON válido. Usa {{nombre_parametro}} sin comillas para insertar valores.');
      }
    }
  }
  return value as AgentCustomTool[];
}

export function customToolsFromJson(value: Prisma.JsonValue | null): AgentCustomTool[] {
  if (value === null) return defaultAgentCustomTools;
  try { return validateAgentCustomTools(value); }
  catch { throw new Error('Stored custom agent tools are invalid'); }
}
