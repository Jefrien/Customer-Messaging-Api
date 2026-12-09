import { Prisma, type PrismaClient } from '../../generated/prisma/client.ts';

export interface SegmentCriteria {
  terms: string[];
  match: 'ANY' | 'ALL';
  periodDays: number;
}

export interface SegmentContact {
  threadKey: string;
  accountId: string;
  phoneNumberId: string;
  peerPhone: string | null;
  peerUserId: string | null;
  displayName: string;
}

export function isManualSegment(criteria: unknown): boolean {
  return typeof criteria === 'object' && criteria !== null && !Array.isArray(criteria) &&
    (criteria as Record<string, unknown>).mode === 'MANUAL';
}

export async function findSegmentContactsForSegment(
  db: PrismaClient,
  segment: { id: string; criteria: unknown },
  phoneNumberId?: string,
): Promise<SegmentContact[]> {
  if (!isManualSegment(segment.criteria)) {
    const criteria = parseSegmentCriteria(segment.criteria);
    return criteria ? findSegmentContacts(db, criteria, phoneNumberId) : [];
  }

  const contacts = await db.$queryRaw<Array<{
    threadKey: string; accountId: string; phoneNumberId: string; peerPhone: string | null;
    peerUserId: string | null; metaName: string | null; customName: string | null;
  }>>`
    SELECT c.threadKey, c.accountId, c.phoneNumberId, c.peerPhone, c.peerUserId, c.metaName, c.customName
    FROM CustomerSegmentMember member
    INNER JOIN WhatsAppContact c ON c.threadKey = member.threadKey
    INNER JOIN WhatsAppMarketingConsent consent ON consent.threadKey = c.threadKey AND consent.optedIn = TRUE
    WHERE member.segmentId = ${segment.id}
      AND (${phoneNumberId ?? null} IS NULL OR c.phoneNumberId = ${phoneNumberId ?? null})
    ORDER BY member.addedAt ASC
    LIMIT 10000
  `;

  return contacts.map((contact) => ({
    threadKey: contact.threadKey,
    accountId: contact.accountId,
    phoneNumberId: contact.phoneNumberId,
    peerPhone: contact.peerPhone,
    peerUserId: contact.peerUserId,
    displayName: contact.customName ?? contact.metaName ?? contact.peerPhone ?? contact.peerUserId ?? 'Contacto',
  }));
}

export function parseSegmentCriteria(value: unknown): SegmentCriteria | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const row = value as Record<string, unknown>;
  if (!Array.isArray(row.terms) || row.terms.length < 1 || row.terms.length > 10) return undefined;
  if (row.terms.some((term) => typeof term !== 'string' || term.trim().length < 2 || term.length > 80)) return undefined;
  if (row.match !== 'ANY' && row.match !== 'ALL') return undefined;
  if (typeof row.periodDays !== 'number' || !Number.isInteger(row.periodDays) || row.periodDays < 1 || row.periodDays > 365) return undefined;
  return { terms: row.terms.map((term) => term.trim().toLocaleLowerCase()), match: row.match, periodDays: row.periodDays };
}

export async function findSegmentContacts(db: PrismaClient, criteria: SegmentCriteria, phoneNumberId?: string): Promise<SegmentContact[]> {
  const from = new Date(Date.now() - criteria.periodDays * 86_400_000);
  const termMatches = criteria.terms.map((term) => Prisma.sql`LOWER(COALESCE(JSON_UNQUOTE(JSON_EXTRACT(m.payload, '$.text.body')), '')) LIKE ${`%${term}%`}`);
  const termPresence = termMatches.map((match) => Prisma.sql`MAX(CASE WHEN (${match}) THEN 1 ELSE 0 END) = 1`);
  const matchCondition = Prisma.join(termPresence, criteria.match === 'ANY' ? ' OR ' : ' AND ');
  const contacts = await db.$queryRaw<Array<{
    threadKey: string; accountId: string; phoneNumberId: string; peerPhone: string | null; peerUserId: string | null;
    metaName: string | null; customName: string | null;
  }>>`
    SELECT c.threadKey, c.accountId, c.phoneNumberId, c.peerPhone, c.peerUserId, c.metaName, c.customName
    FROM WhatsAppContact c
    INNER JOIN WhatsAppMarketingConsent consent ON consent.threadKey = c.threadKey AND consent.optedIn = TRUE
    INNER JOIN WhatsAppMessage m ON m.accountId = c.accountId AND m.phoneNumberId = c.phoneNumberId
      AND ((c.peerPhone IS NOT NULL AND m.peerPhone = c.peerPhone) OR (c.peerUserId IS NOT NULL AND m.peerUserId = c.peerUserId))
    WHERE m.origin = 'CUSTOMER' AND m.receivedAt >= ${from}
      AND (${phoneNumberId ?? null} IS NULL OR c.phoneNumberId = ${phoneNumberId ?? null})
    GROUP BY c.threadKey, c.accountId, c.phoneNumberId, c.peerPhone, c.peerUserId, c.metaName, c.customName
    HAVING (${matchCondition})
    LIMIT 10000
  `;
  return contacts.map((contact) => ({
    threadKey: contact.threadKey,
    accountId: contact.accountId,
    phoneNumberId: contact.phoneNumberId,
    peerPhone: contact.peerPhone,
    peerUserId: contact.peerUserId,
    displayName: contact.customName ?? contact.metaName ?? contact.peerPhone ?? contact.peerUserId ?? 'Contacto',
  }));
}
