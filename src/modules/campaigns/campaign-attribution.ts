import type { Prisma, PrismaClient } from '../../generated/prisma/client.ts';

export const campaignAttributionWindowMs = 7 * 24 * 60 * 60_000;

export async function recordCampaignReply(
  tx: Prisma.TransactionClient,
  threadKey: string,
  replyWamid: string,
  repliedAt: Date,
) {
  const sentAfter = new Date(repliedAt.getTime() - campaignAttributionWindowMs);
  const recipient = await tx.whatsAppCampaignRecipient.findFirst({
    where: { threadKey, status: 'SENT', respondedAt: null, sentAt: { gte: sentAfter, lte: repliedAt } },
    orderBy: { sentAt: 'desc' },
    include: { campaign: { select: { id: true, name: true } } },
  });
  if (!recipient) return false;

  const updated = await tx.whatsAppCampaignRecipient.updateMany({
    where: { id: recipient.id, respondedAt: null },
    data: { respondedAt: repliedAt },
  });
  if (!updated.count) return false;

  const firstDelivery = await tx.whatsAppCampaignRecipient.updateMany({
    where: { id: recipient.id, deliveredAt: null },
    data: { deliveredAt: repliedAt, deliveryStatus: 'replied' },
  });

  await tx.whatsAppCampaign.update({
    where: { id: recipient.campaignId },
    data: { respondedCount: { increment: 1 }, ...(firstDelivery.count ? { deliveredCount: { increment: 1 } } : {}) },
  });
  await tx.conversationActivity.create({
    data: {
      threadKey,
      actor: 'SYSTEM',
      event: 'CAMPAIGN_RESPONSE',
      summary: `El cliente respondió a la campaña «${recipient.campaign.name}»`,
      details: { campaignId: recipient.campaign.id, campaignRecipientId: recipient.id.toString(), replyWamid },
    },
  });
  return true;
}

export async function recordCampaignDeliveryStatus(db: PrismaClient, input: {
  wamid: string;
  status: string;
  occurredAt: Date | null;
}) {
  const recipient = await db.whatsAppCampaignRecipient.findFirst({ where: { providerWamid: input.wamid } });
  if (!recipient) return;

  if (input.status === 'delivered' || input.status === 'read') {
    const firstDelivery = await db.whatsAppCampaignRecipient.updateMany({
      where: { id: recipient.id, deliveredAt: null },
      data: { deliveredAt: input.occurredAt ?? new Date(), deliveryStatus: input.status },
    });
    if (firstDelivery.count) {
      await db.whatsAppCampaign.update({ where: { id: recipient.campaignId }, data: { deliveredCount: { increment: 1 } } });
    } else if (input.status === 'read' && recipient.deliveryStatus !== 'read') {
      await db.whatsAppCampaignRecipient.updateMany({ where: { id: recipient.id, deliveryStatus: 'delivered' }, data: { deliveryStatus: 'read' } });
    }
    return;
  }

  if (input.status === 'failed' && !recipient.deliveredAt && !recipient.respondedAt) {
    const failed = await db.whatsAppCampaignRecipient.updateMany({
      where: { id: recipient.id, deliveredAt: null, respondedAt: null, OR: [{ deliveryStatus: null }, { deliveryStatus: { not: 'failed' } }] },
      data: { deliveryStatus: 'failed' },
    });
    if (failed.count) await db.whatsAppCampaign.update({ where: { id: recipient.campaignId }, data: { failedCount: { increment: 1 } } });
  }
}

export async function attributeRegisteredOrder(db: PrismaClient, input: {
  orderId: bigint;
  threadKey: string;
  revenue: number;
  conversionAt: Date;
  orderReference: string;
}) {
  const respondedAfter = new Date(input.conversionAt.getTime() - campaignAttributionWindowMs);
  try {
    return await db.$transaction(async (tx) => {
      const priorAttribution = await tx.campaignOrderAttribution.findUnique({ where: { orderId: input.orderId } });
      if (priorAttribution) return null;
      const recipient = await tx.whatsAppCampaignRecipient.findFirst({
        where: {
          threadKey: input.threadKey,
          status: 'SENT',
          respondedAt: { not: null, gte: respondedAfter, lte: input.conversionAt },
        },
        orderBy: { respondedAt: 'desc' },
        include: { campaign: { select: { id: true, name: true } } },
      });
      if (!recipient) return null;

      await tx.campaignOrderAttribution.create({
        data: { campaignRecipientId: recipient.id, orderId: input.orderId, revenue: input.revenue },
      });
      await tx.whatsAppCampaignRecipient.update({ where: { id: recipient.id }, data: { attributedRevenue: { increment: input.revenue } } });
      await tx.whatsAppCampaign.update({
        where: { id: recipient.campaignId },
        data: { convertedCount: { increment: 1 }, attributedRevenue: { increment: input.revenue } },
      });
      await tx.conversationActivity.create({
        data: {
          threadKey: input.threadKey,
          actor: 'STAFF',
          event: 'CAMPAIGN_CONVERSION',
          summary: `Pedido ${input.orderReference} registrado · atribuido a «${recipient.campaign.name}» · Q${input.revenue}`,
          details: { campaignId: recipient.campaign.id, orderId: input.orderId.toString(), revenue: input.revenue },
        },
      });
      return { campaignId: recipient.campaign.id, campaignName: recipient.campaign.name, revenue: input.revenue };
    });
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'P2002') return null;
    throw error;
  }
}
