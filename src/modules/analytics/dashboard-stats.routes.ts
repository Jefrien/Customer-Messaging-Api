import type { FastifyPluginAsync } from 'fastify';
import type { PrismaClient } from '../../generated/prisma/client.ts';
import type { createStaffAuthService } from '../auth/staff-auth.ts';

export interface DashboardStatsOptions {
  db: PrismaClient;
  auth: ReturnType<typeof createStaffAuthService>;
}

const stages = ['IN_PROGRESS', 'QUOTED', 'WAITING_CUSTOMER', 'ORDER_DRAFT', 'WON', 'LOST', 'PERSONAL'] as const;
const statuses = ['PLACED', 'PENDING_PAYMENT', 'NEEDS_HUMAN', 'CANCELLED'] as const;

function sessionToken(authorization: string | undefined) {
  return /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(authorization ?? '')?.[1];
}

export const dashboardStatsRoutes: FastifyPluginAsync<DashboardStatsOptions> = async (app, { db, auth }) => {
  app.addHook('onRequest', async (request, reply) => {
    const token = sessionToken(request.headers.authorization);
    if (!token || !await auth.authenticate(token)) {
      return reply.header('WWW-Authenticate', 'Bearer').code(401).send({ message: 'An administrator session is required' });
    }
  });

  app.get<{ Querystring: { days?: string } }>(
    '/dashboard/stats',
    {
      schema: {
        querystring: {
          type: 'object', properties: { days: { type: 'string', enum: ['7', '30', '90'] } }, additionalProperties: false,
        },
      },
    },
    async (request) => {
      const days = Number(request.query.days ?? '30');
      const from = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
      const to = new Date();
      const [messageTotals, conversationCount, pipelineRows, orderRows, registeredOrders, responseTimes] = await Promise.all([
        db.whatsAppMessage.groupBy({
          by: ['origin'], where: { receivedAt: { gte: from, lt: to } }, _count: { _all: true },
        }),
        db.$queryRaw<Array<{ total: bigint }>>`
          SELECT COUNT(*) AS total FROM (
            SELECT accountId, phoneNumberId, peerUserId, CASE WHEN peerUserId IS NULL THEN peerPhone END AS phonePeer
            FROM WhatsAppMessage
            WHERE receivedAt >= ${from} AND receivedAt < ${to}
              AND (peerUserId IS NOT NULL OR peerPhone IS NOT NULL)
            GROUP BY accountId, phoneNumberId, peerUserId, CASE WHEN peerUserId IS NULL THEN peerPhone END
          ) AS conversations
        `,
        db.conversationPipelineEntry.groupBy({
          by: ['stage'], _count: { _all: true },
        }),
        db.customerOrder.groupBy({
          by: ['status'], where: { createdAt: { gte: from, lt: to } }, _count: { _all: true },
        }),
        db.customerOrder.count({ where: { registeredAt: { gte: from, lt: to } } }),
        db.$queryRaw<Array<{
          agentAverageSeconds: number | null;
          agentSamples: bigint;
          humanAverageSeconds: number | null;
          humanSamples: bigint;
        }>>`
          WITH timeline AS (
            SELECT
              message.origin,
              message.sentAt,
              message.receivedAt,
              reply.jobId AS agentReplyJobId,
              tool.jobId AS agentToolJobId,
              LEAD(message.origin) OVER threadMessages AS nextOrigin,
              LEAD(COALESCE(message.sentAt, message.receivedAt)) OVER threadMessages AS nextAt,
              LEAD(reply.jobId) OVER threadMessages AS nextAgentReplyJobId,
              LEAD(tool.jobId) OVER threadMessages AS nextAgentToolJobId
            FROM WhatsAppMessage AS message
            LEFT JOIN AgentReply AS reply ON reply.outgoingRowId = message.rowId
            LEFT JOIN AgentToolExecution AS tool ON tool.outgoingRowId = message.rowId
            WHERE message.receivedAt >= ${from} AND message.receivedAt < ${to}
              AND (message.peerUserId IS NOT NULL OR message.peerPhone IS NOT NULL)
            WINDOW threadMessages AS (
              PARTITION BY message.accountId, message.phoneNumberId, message.peerUserId,
                CASE WHEN message.peerUserId IS NULL THEN message.peerPhone END
              ORDER BY message.rowId
            )
          ), replies AS (
            SELECT origin, nextOrigin, agentReplyJobId, agentToolJobId,
              nextAgentReplyJobId, nextAgentToolJobId,
              TIMESTAMPDIFF(SECOND, COALESCE(sentAt, receivedAt), nextAt) AS elapsedSeconds
            FROM timeline
            WHERE origin = 'CUSTOMER' AND nextOrigin IN ('WHATSAPP_BUSINESS_APP', 'CLOUD_API')
              AND nextAt IS NOT NULL
          )
          SELECT
            AVG(CASE WHEN nextAgentReplyJobId IS NOT NULL OR nextAgentToolJobId IS NOT NULL THEN elapsedSeconds END) AS agentAverageSeconds,
            SUM(CASE WHEN nextAgentReplyJobId IS NOT NULL OR nextAgentToolJobId IS NOT NULL THEN 1 ELSE 0 END) AS agentSamples,
            AVG(CASE WHEN nextAgentReplyJobId IS NULL AND nextAgentToolJobId IS NULL THEN elapsedSeconds END) AS humanAverageSeconds,
            SUM(CASE WHEN nextAgentReplyJobId IS NULL AND nextAgentToolJobId IS NULL THEN 1 ELSE 0 END) AS humanSamples
          FROM replies
          WHERE elapsedSeconds >= 0 AND elapsedSeconds <= 604800
        `,
      ]);

      const count = (origin: string) => messageTotals.find((item) => item.origin === origin)?._count._all ?? 0;
      const pipeline = Object.fromEntries(stages.map((stage) => [stage, pipelineRows.find((item) => item.stage === stage)?._count._all ?? 0]));
      const orders = Object.fromEntries(statuses.map((status) => [status, orderRows.find((item) => item.status === status)?._count._all ?? 0]));
      const timing = responseTimes[0];
      return {
        range: { days, from: from.toISOString(), to: to.toISOString() },
        conversations: Number(conversationCount[0]?.total ?? 0n),
        messages: {
          incoming: count('CUSTOMER'),
          agent: Number(timing?.agentSamples ?? 0n),
          human: Number(timing?.humanSamples ?? 0n),
        },
        responseTime: {
          agentAverageSeconds: timing?.agentAverageSeconds === null || timing?.agentAverageSeconds === undefined ? null : Math.round(Number(timing.agentAverageSeconds)),
          humanAverageSeconds: timing?.humanAverageSeconds === null || timing?.humanAverageSeconds === undefined ? null : Math.round(Number(timing.humanAverageSeconds)),
        },
        pipeline,
        orders: { ...orders, registered: registeredOrders, lostOpportunities: pipeline.LOST },
      };
    },
  );
};
