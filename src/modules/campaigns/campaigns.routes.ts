import type { FastifyPluginAsync } from 'fastify';
import { Prisma, type PrismaClient } from '../../generated/prisma/client.ts';
import type { createStaffAuthService } from '../auth/staff-auth.ts';
import type { AgentConfigurationStore } from '../agent/agent-configuration.ts';
import { conversationKey } from '../conversations/conversation-scope.ts';
import { findSegmentContacts, findSegmentContactsForSegment, isManualSegment, parseSegmentCriteria } from './campaign-segments.ts';
import { createMetaTemplateSync, readMetaMessagingLimit, templateBodyVariableCount } from './meta-campaigns.ts';

interface CampaignRoutesOptions {
  db: PrismaClient;
  auth: ReturnType<typeof createStaffAuthService>;
  accessToken?: string;
  wabaId?: string;
  phoneNumberId?: string;
  configuration: AgentConfigurationStore;
}

function sessionToken(authorization: string | undefined) {
  return /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(authorization ?? '')?.[1];
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function campaignView<T extends { id: string; sentCount: number; failedCount: number; recipients?: Array<{ status: string }> }>(campaign: T) {
  return {
    ...campaign,
    recipientCounts: campaign.recipients?.reduce<Record<string, number>>((counts, item) => {
      counts[item.status] = (counts[item.status] ?? 0) + 1;
      return counts;
    }, {}) ?? {},
    recipients: undefined,
  };
}

export const campaignsRoutes: FastifyPluginAsync<CampaignRoutesOptions> = async (app, options) => {
  const { db, auth, accessToken, wabaId, phoneNumberId, configuration } = options;
  app.addHook('onRequest', async (request, reply) => {
    const token = sessionToken(request.headers.authorization);
    if (!token || !await auth.authenticate(token)) {
      return reply.header('WWW-Authenticate', 'Bearer').code(401).send({ message: 'An administrator session is required' });
    }
  });

  app.get('/campaigns/templates', async () => ({
    items: await db.whatsAppTemplate.findMany({ orderBy: [{ status: 'asc' }, { name: 'asc' }], take: 500 }),
  }));

  app.get('/campaigns/capacity', async (request, reply) => {
    if (!accessToken || !wabaId || !phoneNumberId) return reply.code(503).send({ message: 'Configura META_ACCESS_TOKEN, META_WABA_ID y META_PHONE_NUMBER_ID en el servidor.' });
    try {
      const limit = await readMetaMessagingLimit(accessToken, wabaId);
      const used = await recentOutboundRecipientCount(db);
      const reserve = limit.limit === Number.MAX_SAFE_INTEGER ? 0 : Math.max(5, Math.ceil(limit.limit * 0.1));
      return { tier: limit.tier, limit: limit.limit, used, reserve, available: Math.max(0, limit.limit - reserve - used), windowHours: 24 };
    } catch (error) {
      request.log.warn({ errorName: error instanceof Error ? error.name : 'UnknownError' }, 'Campaign capacity could not be read');
      return reply.code(502).send({ message: 'Meta no permitió confirmar el límite de destinatarios. No programes campañas hasta poder verificarlo.' });
    }
  });

  app.post('/campaigns/templates/sync', async (_request, reply) => {
    if (!accessToken || !wabaId) return reply.code(503).send({ message: 'Configura META_ACCESS_TOKEN y META_WABA_ID en el servidor.' });
    try {
      const synced = await createMetaTemplateSync(db, accessToken, wabaId)();
      return { synced };
    } catch {
      requestLog(app.log, 'Meta template sync failed');
      return reply.code(502).send({ message: 'No se pudieron sincronizar las plantillas de Meta.' });
    }
  });

  app.patch<{ Params: { threadKey: string } }>('/campaigns/contacts/:threadKey/consent', async (request, reply) => {
    const body = request.body;
    if (!/^[a-f0-9]{64}$/.test(request.params.threadKey) || !object(body) || typeof body.optedIn !== 'boolean' ||
        (body.source !== undefined && (typeof body.source !== 'string' || body.source.length > 240))) {
      return reply.code(400).send({ message: 'Datos de consentimiento inválidos.' });
    }
    if (body.optedIn && (typeof body.source !== 'string' || !body.source.trim())) return reply.code(400).send({ message: 'Registra la fuente del permiso antes de incluir al contacto en campañas.' });
    const token = sessionToken(request.headers.authorization)!;
    const staff = await auth.authenticate(token);
    const contact = await db.whatsAppContact.findUnique({ where: { threadKey: request.params.threadKey }, select: { threadKey: true } });
    if (!contact) return reply.code(404).send({ message: 'Contacto no encontrado.' });
    return db.whatsAppMarketingConsent.upsert({
      where: { threadKey: contact.threadKey },
      create: { threadKey: contact.threadKey, optedIn: body.optedIn, source: typeof body.source === 'string' ? body.source.trim() || null : null, updatedBy: staff!.email },
      update: { optedIn: body.optedIn, source: typeof body.source === 'string' ? body.source.trim() || null : null, updatedBy: staff!.email },
    });
  });

  app.get<{ Params: { threadKey: string } }>('/campaigns/contacts/:threadKey/consent', async (request, reply) => {
    if (!/^[a-f0-9]{64}$/.test(request.params.threadKey)) return reply.code(400).send({ message: 'Contacto inválido.' });
    const consent = await db.whatsAppMarketingConsent.findUnique({ where: { threadKey: request.params.threadKey } });
    return consent ?? { threadKey: request.params.threadKey, optedIn: false, source: null, updatedAt: null };
  });

  app.post('/campaigns/segments/preview', async (request, reply) => {
    if (!phoneNumberId || !/^\d+$/.test(phoneNumberId)) return reply.code(503).send({ message: 'Configura META_PHONE_NUMBER_ID en el servidor para segmentar audiencias de campaña.' });
    if (!object(request.body)) return reply.code(400).send({ message: 'Criterios inválidos.' });
    const criteria = parseSegmentCriteria(request.body.criteria);
    if (!criteria) return reply.code(400).send({ message: 'Usa entre 1 y 10 términos, coincidencia ANY o ALL y un periodo entre 1 y 365 días.' });
    const contacts = await findSegmentContacts(db, criteria, phoneNumberId);
    return { count: contacts.length, items: contacts.slice(0, 100).map(({ threadKey, displayName, peerPhone }) => ({ threadKey, displayName, peerPhone })) };
  });

  app.post('/campaigns/segments/suggest', async (request, reply) => {
    if (!object(request.body) || typeof request.body.description !== 'string' || request.body.description.trim().length < 5 || request.body.description.length > 500) {
      return reply.code(400).send({ message: 'Describe a quién quieres encontrar en las conversaciones.' });
    }
    const apiKey = await configuration.getOpenAiApiKey();
    if (!apiKey) return reply.code(503).send({ message: 'Configura la API key de OpenAI en Ajustes para generar listas con el asistente.' });
    const current = await configuration.get();
    try {
      const response = await fetch('https://api.openai.com/v1/responses', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(30_000),
        body: JSON.stringify({
          model: current.model || 'gpt-6-luna',
          reasoning: { effort: 'none' },
          max_output_tokens: 400,
          store: false,
          instructions: 'Convierte una descripción administrativa de una audiencia de clientes en criterios de búsqueda para sus mensajes. Devuelve términos literales o sinónimos cortos que puedan encontrarse en mensajes entrantes en español. No inventes personas ni datos. Limita a 1-10 términos, máximo 80 caracteres cada uno. Devuelve solo JSON válido con terms (string array), match (ANY o ALL) y periodDays (integer 1..365). No incluyas texto de conversaciones ni SQL.',
          input: request.body.description.trim(),
          text: { format: { type: 'json_schema', name: 'segment_criteria', strict: true, schema: { type: 'object', properties: { terms: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 10 }, match: { type: 'string', enum: ['ANY', 'ALL'] }, periodDays: { type: 'integer', minimum: 1, maximum: 365 } }, required: ['terms', 'match', 'periodDays'], additionalProperties: false } } },
        }),
      });
      if (!response.ok) {
        request.log.warn({ status: response.status }, 'Campaign segment suggestion rejected by OpenAI');
        return reply.code(502).send({ message: 'El asistente no pudo sugerir criterios. Intenta describir la audiencia con otras palabras.' });
      }
      const result = await response.json() as { output?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }> };
      const text = result.output?.flatMap((item) => item.content ?? []).find((item) => item.type === 'output_text')?.text;
      const criteria = text ? parseSegmentCriteria(JSON.parse(text) as unknown) : undefined;
      if (!criteria) return reply.code(502).send({ message: 'La sugerencia recibida no tiene criterios válidos.' });
      return { criteria };
    } catch (error) {
      request.log.warn({ errorName: error instanceof Error ? error.name : 'UnknownError' }, 'Campaign segment suggestion failed');
      return reply.code(502).send({ message: 'No se pudo generar la sugerencia del asistente.' });
    }
  });

  app.get('/campaigns/segments', async () => {
    const items = await db.customerSegment.findMany({
      orderBy: { updatedAt: 'desc' }, take: 200,
      include: { _count: { select: { members: true } } },
    });
    return {
      items: items.map(({ _count, ...segment }) => ({
        ...segment,
        mode: isManualSegment(segment.criteria) ? 'MANUAL' : 'DYNAMIC',
        memberCount: _count.members,
      })),
    };
  });

  app.post('/campaigns/segments', async (request, reply) => {
    if (!object(request.body) || typeof request.body.name !== 'string') return reply.code(400).send({ message: 'Nombre de lista requerido.' });
    const name = request.body.name.trim();
    const mode = request.body.mode === 'MANUAL' ? 'MANUAL' : 'DYNAMIC';
    const criteria = mode === 'MANUAL' ? undefined : parseSegmentCriteria(request.body.criteria);
    if (!name || name.length > 120 || (mode === 'DYNAMIC' && !criteria)) return reply.code(400).send({ message: 'Nombre o criterios inválidos.' });
    if (mode === 'DYNAMIC' && (!phoneNumberId || !/^\d+$/.test(phoneNumberId))) return reply.code(503).send({ message: 'Configura META_PHONE_NUMBER_ID en el servidor para crear listas desde conversaciones.' });
    const token = sessionToken(request.headers.authorization)!;
    const staff = await auth.authenticate(token);
    const segment = await db.customerSegment.create({
      data: {
        name,
        description: typeof request.body.description === 'string' ? request.body.description.slice(0, 500) : null,
        criteria: (criteria ?? { mode: 'MANUAL' }) as unknown as Prisma.InputJsonValue,
        createdBy: staff!.email,
      },
    });
    return reply.code(201).send({ ...segment, mode, memberCount: 0, previewCount: 0 });
  });

  app.post<{ Params: { id: string } }>('/campaigns/segments/:id/contacts', async (request, reply) => {
    if (!wabaId || !phoneNumberId || !/^\d+$/.test(wabaId) || !/^\d+$/.test(phoneNumberId)) {
      return reply.code(503).send({ message: 'Configura META_WABA_ID y META_PHONE_NUMBER_ID para agregar contactos.' });
    }
    if (!object(request.body)) return reply.code(400).send({ message: 'Datos del contacto inválidos.' });
    const phone = typeof request.body.phone === 'string' ? request.body.phone.replace(/[^\d]/g, '') : '';
    const name = typeof request.body.name === 'string' ? request.body.name.trim() : '';
    const optedIn = request.body.optedIn === true;
    const consentSource = typeof request.body.consentSource === 'string' ? request.body.consentSource.trim() : '';
    if (!/^\d{7,15}$/.test(phone) || name.length > 160 || typeof request.body.optedIn !== 'boolean') {
      return reply.code(400).send({ message: 'Indica un nombre opcional, un teléfono válido y el estado del consentimiento.' });
    }
    if (optedIn && (!consentSource || consentSource.length > 240)) {
      return reply.code(400).send({ message: 'Indica cómo y cuándo dio permiso para recibir promociones.' });
    }
    const segment = await db.customerSegment.findUnique({ where: { id: request.params.id } });
    if (!segment) return reply.code(404).send({ message: 'Lista no encontrada.' });
    if (!isManualSegment(segment.criteria)) return reply.code(409).send({ message: 'Solo se pueden agregar contactos manualmente a una lista manual.' });

    const token = sessionToken(request.headers.authorization)!;
    const staff = await auth.authenticate(token);
    const existing = await db.whatsAppContact.findFirst({
      where: { accountId: wabaId, phoneNumberId, peerPhone: phone },
      select: { threadKey: true, peerUserId: true },
    });
    const priorMessage = existing ? null : await db.whatsAppMessage.findFirst({
      where: { accountId: wabaId, phoneNumberId, peerPhone: phone, origin: 'CUSTOMER' },
      orderBy: { sentAt: 'desc' }, select: { peerUserId: true },
    });
    const peerUserId = existing?.peerUserId ?? priorMessage?.peerUserId ?? null;
    const threadKey = existing?.threadKey ?? conversationKey({
      accountId: wabaId,
      phoneNumberId,
      peer: peerUserId ? { kind: 'bsuid', value: peerUserId } : { kind: 'phone', value: phone },
    });
    const contact = await db.whatsAppContact.upsert({
      where: { threadKey },
      create: {
        threadKey, accountId: wabaId, phoneNumberId, peerPhone: phone, peerUserId,
        customName: name || null,
      },
      update: name ? { customName: name } : {},
    });
    await db.customerSegmentMember.upsert({
      where: { segmentId_threadKey: { segmentId: segment.id, threadKey } },
      create: { segmentId: segment.id, threadKey, addedBy: staff!.email },
      update: {},
    });
    if (optedIn) {
      await db.whatsAppMarketingConsent.upsert({
        where: { threadKey },
        create: { threadKey, optedIn: true, source: consentSource, updatedBy: staff!.email },
        update: { optedIn: true, source: consentSource, updatedBy: staff!.email },
      });
    }
    const consent = await db.whatsAppMarketingConsent.findUnique({ where: { threadKey }, select: { optedIn: true, source: true } });
    return reply.code(201).send({
      threadKey,
      displayName: contact.customName ?? contact.metaName ?? phone,
      peerPhone: phone,
      optedIn: consent?.optedIn ?? false,
    });
  });

  app.get<{ Params: { id: string } }>('/campaigns/segments/:id/contacts', async (request, reply) => {
    const segment = await db.customerSegment.findUnique({ where: { id: request.params.id } });
    if (!segment) return reply.code(404).send({ message: 'Lista no encontrada.' });
    if (!isManualSegment(segment.criteria)) return reply.code(409).send({ message: 'Esta lista se genera desde conversaciones.' });
    const members = await db.customerSegmentMember.findMany({
      where: { segmentId: segment.id },
      include: { contact: { include: { marketingConsent: { select: { optedIn: true, source: true } } } } },
      orderBy: { addedAt: 'desc' },
      take: 500,
    });
    return {
      items: members.map(({ contact }) => ({
        threadKey: contact.threadKey,
        displayName: contact.customName ?? contact.metaName ?? contact.peerPhone ?? 'Contacto',
        peerPhone: contact.peerPhone,
        optedIn: contact.marketingConsent?.optedIn ?? false,
      })),
    };
  });

  app.delete<{ Params: { id: string; threadKey: string } }>('/campaigns/segments/:id/contacts/:threadKey', async (request, reply) => {
    if (!/^[a-f0-9]{64}$/.test(request.params.threadKey)) return reply.code(400).send({ message: 'Contacto inválido.' });
    const segment = await db.customerSegment.findUnique({ where: { id: request.params.id } });
    if (!segment) return reply.code(404).send({ message: 'Lista no encontrada.' });
    if (!isManualSegment(segment.criteria)) return reply.code(409).send({ message: 'Esta lista se genera desde conversaciones.' });
    await db.customerSegmentMember.deleteMany({ where: { segmentId: segment.id, threadKey: request.params.threadKey } });
    return reply.code(204).send();
  });

  app.delete<{ Params: { id: string } }>('/campaigns/segments/:id', async (request, reply) => {
    const id = request.params.id;
    const linked = await db.whatsAppCampaign.count({ where: { segmentId: id } });
    if (linked) return reply.code(409).send({ message: 'No se puede eliminar una lista que está asociada a campañas.' });
    await db.customerSegment.delete({ where: { id } }).catch(() => undefined);
    return reply.code(204).send();
  });

  app.get('/campaigns', async () => {
    const items = await db.whatsAppCampaign.findMany({
      include: { template: { select: { name: true, language: true, category: true, status: true } }, segment: { select: { name: true } }, recipients: { select: { status: true } } },
      orderBy: { createdAt: 'desc' }, take: 100,
    });
    return { items: items.map(campaignView) };
  });

  app.post('/campaigns', async (request, reply) => {
    const body = request.body;
    if (!object(body) || typeof body.name !== 'string' || typeof body.templateId !== 'string' || typeof body.segmentId !== 'string' || !Array.isArray(body.variables)) {
      return reply.code(400).send({ message: 'Completa el nombre, plantilla, lista y variables.' });
    }
    const name = body.name.trim();
    const variables = body.variables;
    if (!name || name.length > 160 || variables.some((value) => typeof value !== 'string' || value.length > 1024)) return reply.code(400).send({ message: 'Datos de campaña inválidos.' });
    const costPerMessageQ = body.costPerMessageQ ?? 0;
    if (typeof costPerMessageQ !== 'number' || !Number.isFinite(costPerMessageQ) || costPerMessageQ < 0 || costPerMessageQ > 1_000 || Math.round(costPerMessageQ * 100) !== costPerMessageQ * 100) {
      return reply.code(400).send({ message: 'Indica un costo estimado por mensaje entre Q0 y Q1,000 con máximo dos decimales.' });
    }
    const template = await db.whatsAppTemplate.findUnique({ where: { id: body.templateId } });
    const segment = await db.customerSegment.findUnique({ where: { id: body.segmentId } });
    if (!template || !segment) return reply.code(404).send({ message: 'Plantilla o lista no encontrada.' });
    if (template.status !== 'APPROVED' || template.category !== 'MARKETING') return reply.code(400).send({ message: 'Las campañas requieren una plantilla de marketing aprobada.' });
    const variableCount = templateBodyVariableCount(template.components);
    if (variableCount === undefined || variables.length !== variableCount) return reply.code(400).send({ message: 'Esta plantilla usa componentes dinámicos que aún no se pueden completar. Elige una plantilla con cuerpo de texto y variables numeradas.' });
    const components = Array.isArray(template.components) ? template.components : [];
    const header = components.find((component) => object(component) && component.type === 'HEADER');
    const headerImageUrl = body.headerImageUrl;
    if (object(header) && header.format === 'IMAGE') {
      try {
        if (typeof headerImageUrl !== 'string' || headerImageUrl.length > 2048 || new URL(headerImageUrl).protocol !== 'https:') throw new Error('invalid');
      } catch {
        return reply.code(400).send({ message: 'Esta plantilla necesita una URL HTTPS pública para la imagen del encabezado.' });
      }
    } else if (headerImageUrl !== undefined) {
      return reply.code(400).send({ message: 'La plantilla seleccionada no utiliza una imagen de encabezado.' });
    }
    const token = sessionToken(request.headers.authorization)!;
    const staff = await auth.authenticate(token);
    const campaign = await db.whatsAppCampaign.create({ data: { name, templateId: template.id, segmentId: segment.id, variables: { body: variables, headerImageUrl: headerImageUrl ?? null }, costPerMessageCents: Math.round(costPerMessageQ * 100), createdBy: staff!.email } });
    return reply.code(201).send(campaign);
  });

  app.get<{ Params: { id: string } }>('/campaigns/:id/preview', async (request, reply) => {
    if (!phoneNumberId || !/^\d+$/.test(phoneNumberId)) return reply.code(503).send({ message: 'Configura META_PHONE_NUMBER_ID en el servidor.' });
    const campaign = await db.whatsAppCampaign.findUnique({ where: { id: request.params.id }, include: { segment: true, template: true } });
    if (!campaign || campaign.status !== 'DRAFT') return reply.code(404).send({ message: 'No se encontró un borrador para revisar.' });
    if (campaign.template.status !== 'APPROVED' || campaign.template.category !== 'MARKETING') return reply.code(409).send({ message: 'La plantilla ya no está aprobada para marketing.' });
    const contacts = await findSegmentContactsForSegment(db, campaign.segment, phoneNumberId);
    const since = new Date(Date.now() - 7 * 86_400_000);
    const recent = await db.whatsAppCampaignRecipient.findMany({ where: { threadKey: { in: contacts.map((contact) => contact.threadKey) }, status: 'SENT', sentAt: { gte: since } }, select: { threadKey: true }, distinct: ['threadKey'] });
    const recentKeys = new Set(recent.map(({ threadKey }) => threadKey));
    const eligible = contacts.filter((contact) => contact.peerPhone && !recentKeys.has(contact.threadKey));
    return { count: eligible.length, suppressedByFrequencyCap: recentKeys.size, suppressedWithoutPhone: contacts.filter((contact) => !contact.peerPhone).length, items: eligible.slice(0, 100).map(({ threadKey, displayName, peerPhone }) => ({ threadKey, displayName, peerPhone })) };
  });

  app.post<{ Params: { id: string } }>('/campaigns/:id/schedule', async (request, reply) => {
    if (!phoneNumberId || !/^\d+$/.test(phoneNumberId)) return reply.code(503).send({ message: 'Configura META_PHONE_NUMBER_ID en el servidor.' });
    const body = request.body;
    if (!object(body) || typeof body.scheduledAt !== 'string' || !Number.isFinite(Date.parse(body.scheduledAt))) return reply.code(400).send({ message: 'Indica una fecha de inicio válida.' });
    const scheduledAt = new Date(body.scheduledAt);
    if (scheduledAt.getTime() < Date.now() + 5 * 60_000 || scheduledAt.getTime() > Date.now() + 90 * 86_400_000) return reply.code(400).send({ message: 'Programa el envío al menos 5 minutos después y dentro de los próximos 90 días.' });
    const campaign = await db.whatsAppCampaign.findUnique({ where: { id: request.params.id }, include: { segment: true, template: true } });
    if (!campaign || campaign.status !== 'DRAFT') return reply.code(409).send({ message: 'Solo se pueden programar campañas en borrador.' });
    if (campaign.template.status !== 'APPROVED' || campaign.template.category !== 'MARKETING') return reply.code(409).send({ message: 'La plantilla ya no está aprobada para marketing.' });
    const contacts = await findSegmentContactsForSegment(db, campaign.segment, phoneNumberId);
    const coolingOff = Date.now() - 7 * 86_400_000;
    const recentlyMessaged = await db.whatsAppCampaignRecipient.findMany({ where: { threadKey: { in: contacts.map((contact) => contact.threadKey) }, status: 'SENT', sentAt: { gte: new Date(coolingOff) } }, select: { threadKey: true }, distinct: ['threadKey'] });
    const suppressed = new Set(recentlyMessaged.map(({ threadKey }) => threadKey));
    const eligible = contacts.filter((contact) => !suppressed.has(contact.threadKey) && Boolean(contact.peerPhone));
    if (eligible.length > 1000) return reply.code(413).send({ message: 'La lista supera el límite inicial de 1,000 destinatarios por campaña. Divide la audiencia en listas más pequeñas.' });
    if (!eligible.length) return reply.code(409).send({ message: 'No hay destinatarios elegibles con consentimiento y número telefónico. También se excluyen contactos contactados en los últimos 7 días.' });
    await db.$transaction(async (tx) => {
      await tx.whatsAppCampaignRecipient.createMany({ data: eligible.map((contact) => ({ campaignId: campaign.id, threadKey: contact.threadKey, phoneNumberId: contact.phoneNumberId, peerPhone: contact.peerPhone, peerUserId: contact.peerUserId })) });
      await tx.whatsAppCampaign.update({ where: { id: campaign.id }, data: { status: 'SCHEDULED', scheduledAt } });
    });
    return { id: campaign.id, status: 'SCHEDULED', scheduledAt, recipients: eligible.length, suppressedByFrequencyCap: suppressed.size, suppressedWithoutPhone: contacts.filter((contact) => !contact.peerPhone).length };
  });

  app.patch<{ Params: { id: string }; Body: { action: 'pause' | 'resume' | 'cancel' } }>('/campaigns/:id', async (request, reply) => {
    const { action } = request.body ?? {};
    if (!['pause', 'resume', 'cancel'].includes(action)) return reply.code(400).send({ message: 'Acción inválida.' });
    const campaign = await db.whatsAppCampaign.findUnique({ where: { id: request.params.id } });
    if (!campaign) return reply.code(404).send({ message: 'Campaña no encontrada.' });
    if (action === 'pause' && !['SCHEDULED', 'RUNNING'].includes(campaign.status)) return reply.code(409).send({ message: 'La campaña no se puede pausar en su estado actual.' });
    if (action === 'resume' && campaign.status !== 'PAUSED') return reply.code(409).send({ message: 'Solo se pueden reanudar campañas pausadas.' });
    if (action === 'cancel' && ['COMPLETED', 'CANCELLED'].includes(campaign.status)) return reply.code(409).send({ message: 'La campaña ya terminó.' });
    const status = action === 'pause' ? 'PAUSED' : action === 'resume' ? 'RUNNING' : 'CANCELLED';
    return db.whatsAppCampaign.update({ where: { id: campaign.id }, data: { status } });
  });
};

function requestLog(logger: { error: (context: object, message: string) => void }, message: string) {
  logger.error({ event: 'campaign.meta_sync_failed' }, message);
}

async function recentOutboundRecipientCount(db: PrismaClient) {
  const since = new Date(Date.now() - 24 * 60 * 60_000);
  const [row] = await db.$queryRaw<Array<{ recipients: bigint | number }>>`
    SELECT COUNT(DISTINCT COALESCE(peerPhone, peerUserId)) AS recipients
    FROM WhatsAppMessage
    WHERE origin IN ('WHATSAPP_BUSINESS_APP', 'CLOUD_API')
      AND sentAt >= ${since}
      AND (peerPhone IS NOT NULL OR peerUserId IS NOT NULL)
  `;
  return Number(row?.recipients ?? 0);
}
