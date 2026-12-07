import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '../../generated/prisma/client.ts';
import type { MetaTemplate, TemplateSendResult } from './meta-campaigns.ts';
import { readMetaMessagingLimit } from './meta-campaigns.ts';
import { recordCampaignDeliveryStatus } from './campaign-attribution.ts';

interface CampaignLog {
  info: (context: object, message: string) => void;
  warn: (context: object, message: string) => void;
  error: (context: object, message: string) => void;
}

export type TemplateSender = (input: {
  phoneNumberId: string;
  phone: string;
  template: MetaTemplate;
  variables: string[];
  headerImageUrl?: string;
  displayName: string;
}) => Promise<TemplateSendResult>;

const pollMs = 2_000;
const pacingMs = 2_000;
const activeStartHour = 9;
const activeEndHour = 19;

function withinLocalSendHours(now: Date) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Guatemala', hour: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const hour = Number(parts.find((part) => part.type === 'hour')?.value ?? '0');
  return hour >= activeStartHour && hour < activeEndHour;
}

function wait(milliseconds: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const finish = () => {
      clearTimeout(timeout)
      signal.removeEventListener('abort', finish)
      resolve()
    }
    const timeout = setTimeout(finish, milliseconds)
    signal.addEventListener('abort', finish, { once: true })
  });
}

export async function runCampaignWorker(options: {
  db: PrismaClient;
  send: TemplateSender;
  accessToken: string;
  wabaId: string;
  phoneNumberId: string;
  signal: AbortSignal;
  logger: CampaignLog;
}) {
  const { db, send, accessToken, wabaId, phoneNumberId, signal, logger } = options;
  logger.info({ pacingMs, activeStartHour, activeEndHour, timeZone: 'America/Guatemala' }, 'WhatsApp campaign worker started');
  let cachedLimit: { tier: string; limit: number } | undefined;
  let limitReadAt = 0;
  await db.whatsAppCampaignThrottle.upsert({ where: { id: 'primary' }, create: { id: 'primary' }, update: {} });
  while (!signal.aborted) {
    try {
      const campaign = await db.whatsAppCampaign.findFirst({
        where: { status: { in: ['SCHEDULED', 'RUNNING'] }, OR: [{ scheduledAt: null }, { scheduledAt: { lte: new Date() } }] },
        orderBy: [{ scheduledAt: 'asc' }, { createdAt: 'asc' }],
        include: { template: true },
      });
      if (!campaign) {
        await wait(pollMs, signal);
        continue;
      }
      if (!withinLocalSendHours(new Date())) {
        await wait(60_000, signal);
        continue;
      }
      if (!cachedLimit || Date.now() - limitReadAt > 15 * 60_000) {
        try {
          cachedLimit = await readMetaMessagingLimit(accessToken, wabaId);
          limitReadAt = Date.now();
        } catch (error) {
          await db.whatsAppCampaign.updateMany({ where: { id: campaign.id, status: { in: ['SCHEDULED', 'RUNNING'] } }, data: { status: 'PAUSED' } });
          logger.error({ campaignId: campaign.id, errorName: error instanceof Error ? error.name : 'UnknownError' }, 'Campaign paused because Meta messaging capacity could not be verified');
          continue;
        }
      }
      const usedRecipients = await readRecentRecipientCount(db);
      const reserve = cachedLimit.limit === Number.MAX_SAFE_INTEGER ? 0 : Math.max(5, Math.ceil(cachedLimit.limit * 0.1));
      const safeLimit = Math.max(0, cachedLimit.limit - reserve);
      if (usedRecipients >= safeLimit) {
        logger.warn({ campaignId: campaign.id, tier: cachedLimit.tier, usedRecipients, safeLimit, reserve }, 'Campaign waiting for the Meta 24-hour recipient capacity to refresh');
        await wait(5 * 60_000, signal);
        continue;
      }
      if (campaign.template.status !== 'APPROVED' || campaign.template.category !== 'MARKETING') {
        await db.whatsAppCampaign.update({ where: { id: campaign.id }, data: { status: 'PAUSED' } });
        logger.warn({ campaignId: campaign.id, templateStatus: campaign.template.status }, 'Campaign paused because its Meta template is not approved');
        continue;
      }
      if (campaign.status === 'SCHEDULED') {
        await db.whatsAppCampaign.updateMany({ where: { id: campaign.id, status: 'SCHEDULED' }, data: { status: 'RUNNING', startedAt: new Date() } });
      }
      await db.whatsAppCampaignRecipient.updateMany({
        where: { campaignId: campaign.id, status: 'SENDING', updatedAt: { lt: new Date(Date.now() - 5 * 60_000) } },
        data: { status: 'FAILED', leaseToken: null, error: 'Worker stopped before the send result was saved; outcome is unknown.' },
      });
      const recipient = await db.whatsAppCampaignRecipient.findFirst({ where: { campaignId: campaign.id, status: 'READY' }, orderBy: { id: 'asc' } });
      if (!recipient) {
        const remaining = await db.whatsAppCampaignRecipient.count({ where: { campaignId: campaign.id, status: { in: ['READY', 'SENDING'] } } });
        if (!remaining) await db.whatsAppCampaign.updateMany({ where: { id: campaign.id, status: 'RUNNING' }, data: { status: 'COMPLETED', completedAt: new Date() } });
        await wait(pollMs, signal);
        continue;
      }
      const leaseToken = randomUUID();
      const claim = await db.whatsAppCampaignRecipient.updateMany({
        where: { id: recipient.id, status: 'READY' },
        data: { status: 'SENDING', leaseToken, attempts: { increment: 1 } },
      });
      if (!claim.count) continue;
      const consent = await db.whatsAppMarketingConsent.findUnique({ where: { threadKey: recipient.threadKey }, select: { optedIn: true } });
      if (!consent?.optedIn || !recipient.peerPhone || recipient.phoneNumberId !== phoneNumberId) {
        await finishRecipient(db, recipient.id, leaseToken, { status: 'SUPPRESSED', error: 'No active marketing consent, phone number, or configured sender number.' });
        continue;
      }
      const contact = await db.whatsAppContact.findUnique({ where: { threadKey: recipient.threadKey }, select: { accountId: true, metaName: true, customName: true } });
      const rateSlot = await acquireRateSlot(db);
      if (!rateSlot) {
        await db.whatsAppCampaignRecipient.updateMany({
          where: { id: recipient.id, status: 'SENDING', leaseToken },
          data: { status: 'READY', leaseToken: null, attempts: { decrement: 1 }, error: null },
        });
        await wait(250, signal);
        continue;
      }
      const result = await send({
        phoneNumberId: recipient.phoneNumberId,
        phone: recipient.peerPhone,
        template: campaign.template,
        ...readCampaignVariables(campaign.variables),
        displayName: contact?.customName ?? contact?.metaName ?? 'Hola',
      });
      if (result.kind === 'accepted' && result.wamid) {
        await finishRecipient(db, recipient.id, leaseToken, { status: 'SENT', providerWamid: result.wamid, sentAt: new Date() });
        const sentAt = new Date();
        if (contact) {
          await db.whatsAppMessage.upsert({
            where: { accountId_phoneNumberId_wamid: { accountId: contact.accountId, phoneNumberId: recipient.phoneNumberId, wamid: result.wamid } },
            create: {
              accountId: contact.accountId,
              phoneNumberId: recipient.phoneNumberId,
              wamid: result.wamid,
              origin: 'CLOUD_API',
              type: 'template',
              peerPhone: recipient.peerPhone,
              peerUserId: recipient.peerUserId,
              sentAt,
              payload: { type: 'template', template: { name: campaign.template.name, language: campaign.template.language } },
            },
            update: {},
          });
          const earlyStatus = await db.whatsAppMessageStatus.findFirst({
            where: { accountId: contact.accountId, phoneNumberId: recipient.phoneNumberId, wamid: result.wamid },
            orderBy: { receivedAt: 'desc' },
            select: { status: true, occurredAt: true },
          });
          if (earlyStatus) await recordCampaignDeliveryStatus(db, { wamid: result.wamid, status: earlyStatus.status, occurredAt: earlyStatus.occurredAt });
        }
        await db.whatsAppCampaign.update({ where: { id: campaign.id }, data: { sentCount: { increment: 1 }, lastSentAt: sentAt } });
        logger.info({ campaignId: campaign.id, recipientId: recipient.id.toString(), providerWamid: result.wamid }, 'Campaign template accepted by Meta');
      } else {
        if (result.providerCode === 131049) {
          await finishRecipient(db, recipient.id, leaseToken, { status: 'SUPPRESSED', providerCode: result.providerCode, error: 'Meta applied a recipient-level marketing limit.' });
          logger.warn({ campaignId: campaign.id, recipientId: recipient.id.toString(), providerCode: result.providerCode }, 'Meta suppressed this marketing recipient');
          await wait(pacingMs, signal);
          continue;
        }
        await finishRecipient(db, recipient.id, leaseToken, { status: 'FAILED', ...(result.providerCode === undefined ? {} : { providerCode: result.providerCode }), error: result.kind === 'unknown' ? 'Meta send outcome is unknown.' : 'Meta rejected the template message.' });
        await db.whatsAppCampaign.update({ where: { id: campaign.id }, data: { failedCount: { increment: 1 } } });
        logger.warn({ campaignId: campaign.id, recipientId: recipient.id.toString(), outcome: result.kind, providerCode: result.providerCode }, 'Campaign recipient send failed');
        if (result.kind === 'unknown' || [80007, 130429, 131009, 131048, 132000, 132001, 132015, 132016].includes(result.providerCode ?? -1)) {
          await db.whatsAppCampaign.updateMany({ where: { id: campaign.id, status: 'RUNNING' }, data: { status: 'PAUSED' } });
          if (result.providerCode === 132015 || result.providerCode === 132016) {
            await db.whatsAppTemplate.update({ where: { id: campaign.templateId }, data: { status: result.providerCode === 132015 ? 'PAUSED' : 'DISABLED' } });
          }
          logger.error({ campaignId: campaign.id, providerCode: result.providerCode }, 'Campaign paused after a Meta rate, template, or quality rejection');
        }
      }
      await wait(pacingMs, signal);
    } catch (error) {
      logger.error({ errorName: error instanceof Error ? error.name : 'UnknownError', message: error instanceof Error ? error.message.slice(0, 300) : 'Unknown error' }, 'Campaign worker iteration failed');
      await wait(10_000, signal);
    }
  }
}

async function acquireRateSlot(db: PrismaClient) {
  const now = new Date();
  const claim = await db.whatsAppCampaignThrottle.updateMany({
    where: { id: 'primary', OR: [{ nextSendAt: null }, { nextSendAt: { lte: now } }] },
    data: { nextSendAt: new Date(now.getTime() + pacingMs) },
  });
  return claim.count === 1;
}

async function readRecentRecipientCount(db: PrismaClient) {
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

async function finishRecipient(db: PrismaClient, id: bigint, leaseToken: string, data: Record<string, unknown>) {
  await db.whatsAppCampaignRecipient.updateMany({ where: { id, status: 'SENDING', leaseToken }, data: { ...data, leaseToken: null } });
}

function readCampaignVariables(value: unknown): { variables: string[]; headerImageUrl?: string } {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return { variables: [] };
  const data = value as Record<string, unknown>;
  const variables = Array.isArray(data.body) && data.body.every((item) => typeof item === 'string') ? data.body : [];
  return { variables, ...(typeof data.headerImageUrl === 'string' ? { headerImageUrl: data.headerImageUrl } : {}) };
}
