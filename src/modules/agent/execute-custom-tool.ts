import { Prisma, type PrismaClient } from '../../generated/prisma/client.ts';
import { conversationKey, lockConversation, resolveConversationIdentity } from '../conversations/conversation-scope.ts';
import type { SendText } from '../conversations/send-conversation-message.ts';
import type { SendImage } from '../whatsapp/cloud-api.ts';
import type { AgentCustomTool, AgentToolParameter } from './agent-tools.ts';
import { isAgentJobAllowed, readAgentControl } from './conversation-agent-control.ts';
import type { ClaimedAgentJob } from './prisma-agent-queue.ts';

const maximumResponseBytes = 24 * 1024;

export function customToolFunction(tool: AgentCustomTool) {
  const properties: Record<string, unknown> = {};
  for (const parameter of tool.parameters) {
    const nullable = !parameter.required;
    const type = parameter.type === 'enum' ? 'string' : parameter.type;
    properties[parameter.name] = {
      type: nullable ? [type, 'null'] : type,
      description: parameter.description,
      ...(parameter.type === 'enum' ? { enum: nullable ? [...parameter.enumValues, null] : parameter.enumValues } : {}),
    };
  }
  return {
    type: 'function',
    name: tool.name,
    description: tool.description,
    strict: true,
    parameters: { type: 'object', properties, required: tool.parameters.map((parameter) => parameter.name), additionalProperties: false },
  };
}

function validateArguments(tool: AgentCustomTool, value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('Los datos de la herramienta no son válidos.');
  const args = value as Record<string, unknown>;
  const allowed = new Set(tool.parameters.map((parameter) => parameter.name));
  if (Object.keys(args).some((key) => !allowed.has(key))) throw new Error('La herramienta recibió parámetros inesperados.');
  for (const parameter of tool.parameters) {
    const item = args[parameter.name];
    if (item === undefined || item === null) {
      if (parameter.required) throw new Error(`Falta el parámetro ${parameter.name}.`);
      continue;
    }
    if (!matchesParameter(parameter, item)) throw new Error(`El parámetro ${parameter.name} tiene un tipo o valor no válido.`);
  }
  return args;
}

function matchesParameter(parameter: AgentToolParameter, value: unknown) {
  switch (parameter.type) {
    case 'string': return typeof value === 'string' && value.length <= 8000;
    case 'number': return typeof value === 'number' && Number.isFinite(value);
    case 'integer': return typeof value === 'number' && Number.isSafeInteger(value);
    case 'boolean': return typeof value === 'boolean';
    case 'enum': return typeof value === 'string' && parameter.enumValues.includes(value);
  }
}

function interpolate(template: string, args: Record<string, unknown>, encode: boolean) {
  return template.replace(/\{\{([a-z][a-z0-9_]*)\}\}/g, (_match, key: string) => {
    const value = args[key];
    const text = value === null || value === undefined ? '' : String(value);
    return encode ? encodeURIComponent(text) : text;
  });
}

function jsonBody(template: string, args: Record<string, unknown>) {
  const body = template.replace(/\{\{([a-z][a-z0-9_]*)\}\}/g, (_match, key: string) => JSON.stringify(args[key] ?? null));
  return JSON.parse(body) as unknown;
}

async function readResponseBounded(response: Response) {
  if (!response.body) return { text: '', truncated: false };
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  let truncated = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const remaining = maximumResponseBytes - length;
      if (value.byteLength > remaining) {
        chunks.push(value.subarray(0, Math.max(remaining, 0)));
        length = maximumResponseBytes;
        truncated = true;
        await reader.cancel();
        break;
      }
      chunks.push(value);
      length += value.byteLength;
    }
  } finally { reader.releaseLock(); }
  return { text: new TextDecoder().decode(Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)), length)), truncated };
}

function redactExternalResponse(text: string, headers: Array<{ name: string; value: string }>) {
  const secretValues = headers.flatMap((header) => {
    const reference = /^\{\{secret:([A-Z][A-Z0-9_]{1,99})\}\}$/.exec(header.value);
    const value = reference ? process.env[reference[1]] : undefined;
    return value && value.length >= 4 ? [value] : [];
  });
  let redacted = text;
  for (const secret of secretValues) redacted = redacted.replaceAll(secret, '[REDACTED]');
  try {
    const parsed: unknown = JSON.parse(redacted);
    const scrub = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(scrub);
      if (typeof value !== 'object' || value === null) return value;
      return Object.fromEntries(Object.entries(value).map(([key, item]) =>
        [key, /(password|secret|token|api[-_]?key|authorization|credential)/i.test(key) ? '[REDACTED]' : scrub(item)],
      ));
    };
    return JSON.stringify(scrub(parsed));
  } catch {
    return redacted;
  }
}

function resultJson(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

export function createCustomToolExecutor(db: PrismaClient, sendText: SendText | undefined, sendImage: SendImage | undefined) {
  return async (job: ClaimedAgentJob, tool: AgentCustomTool, rawArgs: unknown, signal: AbortSignal) => {
    const identity = resolveConversationIdentity(job.message);
    if (!identity) return { status: 'failed', reason: 'missing_recipient' };
    const args = validateArguments(tool, rawArgs);
    const action = `custom_${tool.id}`;
    const threadKey = conversationKey(identity);
    const reservation = await db.$transaction(async (tx) => {
      await lockConversation(tx, identity);
      const owner = await tx.agentJob.findFirst({
        where: { messageRowId: job.id, leaseToken: job.leaseToken, availableAt: { gt: new Date() }, finishedAt: null },
        select: { message: { select: { receivedAt: true } } },
      });
      if (!owner) return { kind: 'interrupted' as const };
      const control = await readAgentControl(tx, threadKey);
      if ((control?.contextResetAfterRowId ?? null) !== job.contextResetAfterRowId || !isAgentJobAllowed(control, owner.message.receivedAt)) {
        return { kind: 'operator_controlled' as const };
      }
      const prior = await tx.agentToolExecution.findUnique({ where: { jobId_action: { jobId: job.id, action } } });
      if (prior) {
        if (prior.state === 'ACCEPTED') return { kind: 'done' as const, result: prior.result ?? { status: 'completed' } };
        if (prior.state === 'REJECTED') return { kind: 'done' as const, result: prior.result ?? { status: 'failed' } };
        return { kind: 'unknown' as const };
      }
      await tx.agentToolExecution.create({ data: { jobId: job.id, action, threadKey, state: 'SENDING' } });
      return { kind: 'reserved' as const };
    }, { isolationLevel: 'ReadCommitted' });

    if (reservation.kind !== 'reserved') {
      if (reservation.kind === 'done') return reservation.result;
      return { status: reservation.kind };
    }

    const executionWhere = { jobId_action: { jobId: job.id, action } };
    try {
      signal.throwIfAborted();
      if (tool.action.type === 'send_message') {
        if (!sendText) throw new Error('WhatsApp messaging is not configured.');
        const text = interpolate(tool.action.textTemplate, args, false).trim();
        if (!text || [...text].length > 4096) throw new Error('El mensaje generado está vacío o supera el límite de WhatsApp.');
        const result = await sendText(identity, text, signal);
        if (result.kind !== 'accepted') {
          const outcome = result.kind === 'rejected' ? { status: 'failed', reason: 'meta_rejected' } : { status: 'unknown' };
          await db.agentToolExecution.update({ where: executionWhere, data: { state: result.kind === 'rejected' ? 'REJECTED' : 'UNKNOWN', providerCode: result.kind === 'rejected' ? result.providerCode : undefined, result: resultJson(outcome) } });
          return outcome;
        }
        const { peer } = identity;
        const outcome = { status: 'sent', wamid: result.wamid };
        await db.agentToolExecution.update({
          where: executionWhere,
          data: {
            state: 'ACCEPTED', providerWamid: result.wamid, result: resultJson(outcome),
            outgoing: { create: {
              accountId: identity.accountId, phoneNumberId: identity.phoneNumberId, wamid: result.wamid,
              origin: 'CLOUD_API', type: 'text', peerPhone: job.message.peerPhone,
              peerUserId: peer.kind === 'bsuid' ? peer.value : null, peerParentUserId: job.message.peerParentUserId,
              sentAt: new Date(), payload: { id: result.wamid, type: 'text', text: { body: text }, agent_action: action, ...(peer.kind === 'bsuid' ? { to_user_id: peer.value } : { to: peer.value }) },
            } },
          },
        });
        return outcome;
      }

      if (tool.action.type === 'send_image' || tool.action.type === 'send_message_with_image') {
        if (!sendImage) throw new Error('WhatsApp image messaging is not configured.');
        const imageUrl = interpolate(tool.action.imageUrlTemplate, args, true);
        const caption = tool.action.type === 'send_message_with_image'
          ? interpolate(tool.action.captionTemplate, args, false).trim()
          : '';
        if (imageUrl.length > 2048 || !caption && tool.action.type === 'send_message_with_image' || [...caption].length > 1000) {
          throw new Error('La imagen o su texto generado no son válidos.');
        }
        const result = await sendImage(identity, imageUrl, caption, signal);
        if (result.kind !== 'accepted') {
          const outcome = result.kind === 'rejected' ? { status: 'failed', reason: 'meta_rejected' } : { status: 'unknown' };
          await db.agentToolExecution.update({ where: executionWhere, data: { state: result.kind === 'rejected' ? 'REJECTED' : 'UNKNOWN', providerCode: result.kind === 'rejected' ? result.providerCode : undefined, result: resultJson(outcome) } });
          return outcome;
        }
        const { peer } = identity;
        const outcome = { status: 'sent', wamid: result.wamid };
        await db.agentToolExecution.update({
          where: executionWhere,
          data: {
            state: 'ACCEPTED', providerWamid: result.wamid, result: resultJson(outcome),
            outgoing: { create: {
              accountId: identity.accountId, phoneNumberId: identity.phoneNumberId, wamid: result.wamid,
              origin: 'CLOUD_API', type: 'image', peerPhone: job.message.peerPhone,
              peerUserId: peer.kind === 'bsuid' ? peer.value : null, peerParentUserId: job.message.peerParentUserId,
              sentAt: new Date(), payload: { id: result.wamid, type: 'image', image: { link: imageUrl, ...(caption ? { caption } : {}) }, agent_action: action, ...(peer.kind === 'bsuid' ? { to_user_id: peer.value } : { to: peer.value }) },
            } },
          },
        });
        return outcome;
      }

      const allowedHosts = new Set((process.env.AGENT_HTTP_ALLOWED_HOSTS ?? '').split(',').map((host) => host.trim().toLowerCase()).filter(Boolean));
      const url = new URL(interpolate(tool.action.url, args, true));
      if (url.href.length > 4096 || url.protocol !== 'https:' || !allowedHosts.has(url.hostname.toLowerCase())) throw new Error('El dominio o URL de la herramienta HTTP no está permitido.');
      const headers = new Headers();
      for (const header of tool.action.headers) {
        const secretRef = /^\{\{secret:([A-Z][A-Z0-9_]{1,99})\}\}$/.exec(header.value);
        const value = secretRef ? process.env[secretRef[1]] : interpolate(header.value, args, false);
        if (value === undefined || value.length > 2048 || /[\r\n]/.test(value)) throw new Error('Un header de la herramienta no se pudo resolver.');
        headers.set(header.name, value);
      }
      let body: string | undefined;
      if (tool.action.bodyTemplate !== null) {
        body = JSON.stringify(jsonBody(tool.action.bodyTemplate, args));
        if (Buffer.byteLength(body) > 64 * 1024) throw new Error('El body HTTP supera el límite de 64 KB.');
        if (!headers.has('content-type')) headers.set('content-type', 'application/json');
      }
      const response = await fetch(url, { method: tool.action.method, headers, body: tool.action.method === 'GET' ? undefined : body, redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]) });
      const payload = await readResponseBounded(response);
      const outcome = { status: response.ok ? 'success' : 'http_error', statusCode: response.status, body: redactExternalResponse(payload.text, tool.action.headers), truncated: payload.truncated };
      const state = response.ok ? 'ACCEPTED' : response.status >= 500 ? 'UNKNOWN' : 'REJECTED';
      await db.agentToolExecution.update({ where: executionWhere, data: { state, result: resultJson(outcome) } });
      return outcome;
    } catch (error) {
      const uncertain = signal.aborted || (error instanceof Error && error.name === 'TimeoutError');
      const outcome = { status: uncertain ? 'unknown' : 'failed', reason: error instanceof Error ? error.message.slice(0, 300) : 'execution_failed' };
      await db.agentToolExecution.update({ where: executionWhere, data: { state: uncertain ? 'UNKNOWN' : 'REJECTED', result: resultJson(outcome) } }).catch(() => undefined);
      return outcome;
    }
  };
}
