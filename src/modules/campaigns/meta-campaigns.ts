import type { PrismaClient } from '../../generated/prisma/client.ts';

const graphBase = 'https://graph.facebook.com/v27.0';

export interface MetaTemplate {
  id: string;
  name: string;
  language: string;
  category: string;
  status: string;
  quality: string | null;
  components: unknown;
}

export interface TemplateSendResult {
  kind: 'accepted' | 'rejected' | 'unknown';
  wamid?: string;
  providerCode?: number;
}

const messagingLimits: Record<string, number> = {
  TIER_50: 50,
  TIER_250: 250,
  TIER_2K: 2_000,
  TIER_10K: 10_000,
  TIER_100K: 100_000,
  TIER_UNLIMITED: Number.MAX_SAFE_INTEGER,
};

export async function readMetaMessagingLimit(accessToken: string, wabaId: string, request: typeof fetch = fetch) {
  if (!/^\d+$/.test(wabaId)) throw new Error('META_WABA_ID is invalid');
  const url = new URL(`${graphBase}/${wabaId}`);
  url.searchParams.set('fields', 'whatsapp_business_manager_messaging_limit');
  const response = await request(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
    redirect: 'error',
    signal: AbortSignal.timeout(12_000),
  });
  const body: unknown = await response.json().catch(() => undefined);
  if (!response.ok || !isRecord(body) || typeof body.whatsapp_business_manager_messaging_limit !== 'string') {
    throw new Error(`Could not read WhatsApp Business messaging limit (HTTP ${response.status})`);
  }
  const tier = body.whatsapp_business_manager_messaging_limit;
  const limit = messagingLimits[tier];
  if (limit === undefined) throw new Error(`Meta returned an unsupported WhatsApp messaging limit: ${tier}`);
  return { tier, limit };
}

export function templateBodyVariableCount(components: unknown): number | undefined {
  if (!Array.isArray(components)) return undefined;
  const body = components.find((component) => isRecord(component) && component.type === 'BODY');
  const header = components.find((component) => isRecord(component) && component.type === 'HEADER');
  if (!isRecord(body) || typeof body.text !== 'string' ||
      (header && (!isRecord(header) || (header.format !== 'IMAGE' && (header.format !== 'TEXT' || typeof header.text !== 'string' || /\{\{\d+\}\}/.test(header.text)))))) return undefined;
  const placeholders = [...new Set([...body.text.matchAll(/\{\{(\d+)\}\}/g)].map((match) => Number(match[1])))];
  const count = placeholders.length ? Math.max(...placeholders) : 0;
  const unresolved = body.text.replace(/\{\{\d+\}\}/g, '');
  if (placeholders.length !== count || unresolved.includes('{{') || unresolved.includes('}}') || JSON.stringify(components).replace(JSON.stringify(body.text), '').includes('{{')) return undefined;
  return count;
}

export function createMetaTemplateSync(db: PrismaClient, accessToken: string, wabaId: string, request: typeof fetch = fetch) {
  return async (): Promise<number> => {
    if (!/^\d+$/.test(wabaId)) throw new Error('META_WABA_ID must contain digits only');
    let url = new URL(`${graphBase}/${wabaId}/message_templates`);
    url.searchParams.set('fields', 'id,name,language,category,status,quality_score,components');
    url.searchParams.set('limit', '100');
    let synced = 0;
    const activeIds: string[] = [];
    let complete = false;
    for (let page = 0; page < 20; page += 1) {
      const response = await request(url, {
        headers: { Authorization: `Bearer ${accessToken}` },
        redirect: 'error',
        signal: AbortSignal.timeout(15_000),
      });
      const body: unknown = await response.json().catch(() => undefined);
      if (!response.ok) throw new Error(`Meta template sync failed with HTTP ${response.status}`);
      if (typeof body !== 'object' || body === null || !Array.isArray((body as Record<string, unknown>).data)) {
        throw new Error('Meta returned an invalid template list');
      }
      for (const raw of (body as { data: unknown[] }).data) {
        if (!isRecord(raw) || typeof raw.id !== 'string' || typeof raw.name !== 'string' || typeof raw.language !== 'string' ||
            typeof raw.category !== 'string' || typeof raw.status !== 'string' || !Array.isArray(raw.components)) continue;
        const quality = isRecord(raw.quality_score) && typeof raw.quality_score.score === 'string' ? raw.quality_score.score : null;
        await db.whatsAppTemplate.upsert({
          where: { id: raw.id },
          create: { id: raw.id, name: raw.name, language: raw.language, category: raw.category, status: raw.status, quality, components: raw.components as object[] },
          update: { name: raw.name, language: raw.language, category: raw.category, status: raw.status, quality, components: raw.components as object[], syncedAt: new Date() },
        });
        activeIds.push(raw.id);
        synced += 1;
      }
      const paging = (body as Record<string, unknown>).paging;
      const next = isRecord(paging) && isRecord(paging.cursors) && typeof paging.next === 'string' ? paging.next : undefined;
      if (!next) {
        complete = true;
        break;
      }
      const parsed = new URL(next);
      if (parsed.protocol !== 'https:' || parsed.hostname !== 'graph.facebook.com' || !parsed.pathname.includes('/message_templates')) break;
      url = parsed;
    }
    if (!complete) throw new Error('Meta template pagination exceeded the supported page limit');
    await db.whatsAppTemplate.updateMany({ where: { id: { notIn: activeIds } }, data: { status: 'NOT_FOUND', syncedAt: new Date() } });
    return synced;
  };
}

export function createMetaTemplateSender(accessToken: string, request: typeof fetch = fetch) {
  return async (input: {
    phoneNumberId: string;
    phone: string;
    template: MetaTemplate;
    variables: string[];
    headerImageUrl?: string;
    displayName: string;
  }): Promise<TemplateSendResult> => {
    if (!/^\d+$/.test(input.phoneNumberId) || !/^\d{7,15}$/.test(input.phone) || input.template.status !== 'APPROVED') return { kind: 'rejected' };
    const components = Array.isArray(input.template.components) ? input.template.components : [];
    const body = components.find((component) => isRecord(component) && component.type === 'BODY');
    const header = components.find((component) => isRecord(component) && component.type === 'HEADER');
    if (!isRecord(body) || typeof body.text !== 'string' || (isRecord(header) && header.format !== 'TEXT' && header.format !== 'IMAGE')) return { kind: 'rejected' };
    const placeholders = [...new Set([...body.text.matchAll(/\{\{(\d+)\}\}/g)].map((match) => Number(match[1])))];
    const count = placeholders.length ? Math.max(...placeholders) : 0;
    if (placeholders.length !== count || input.variables.length !== count || input.variables.some((value) => typeof value !== 'string' || value.length > 1024)) {
      return { kind: 'rejected' };
    }
    const values = input.variables.map((value) => value === '{{name}}' ? input.displayName.slice(0, 80) : value);
    const templateComponents: Array<Record<string, unknown>> = [];
    if (isRecord(header) && header.format === 'IMAGE') {
      let safeImageUrl = false;
      try { safeImageUrl = new URL(input.headerImageUrl ?? '').protocol === 'https:'; } catch {}
      if (!safeImageUrl || !input.headerImageUrl || input.headerImageUrl.length > 2048) return { kind: 'rejected' };
      templateComponents.push({ type: 'header', parameters: [{ type: 'image', image: { link: input.headerImageUrl } }] });
    }
    if (count > 0) templateComponents.push({ type: 'body', parameters: values.map((text) => ({ type: 'text', text })) });
    try {
      const response = await request(`${graphBase}/${input.phoneNumberId}/messages`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: input.phone,
          type: 'template',
          template: {
            name: input.template.name,
            language: { code: input.template.language },
            ...(templateComponents.length ? { components: templateComponents } : {}),
          },
        }),
        redirect: 'error',
        signal: AbortSignal.timeout(12_000),
      });
      const result: unknown = await response.json().catch(() => undefined);
      if (!response.ok) {
        const error = isRecord(result) && isRecord(result.error) ? result.error : undefined;
        const code = error && typeof error.code === 'number' ? error.code : undefined;
        return response.status >= 500 ? { kind: 'unknown' } : { kind: 'rejected', ...(code === undefined ? {} : { providerCode: code }) };
      }
      const messages = isRecord(result) && Array.isArray(result.messages) ? result.messages : [];
      const wamid = isRecord(messages[0]) && typeof messages[0].id === 'string' ? messages[0].id : undefined;
      return wamid?.startsWith('wamid.') ? { kind: 'accepted', wamid } : { kind: 'unknown' };
    } catch {
      return { kind: 'unknown' };
    }
  };
}

function isRecord(value: unknown): value is Record<string, any> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
