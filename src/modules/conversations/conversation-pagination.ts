import type { ConversationIdentity } from './conversation-reader.ts';

const maxRowId = 9_223_372_036_854_775_807n;

export function encodeOpaque(value: readonly string[]): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function decodeOpaque(value: string): unknown[] | undefined {
  if (value.length > 2048 || !/^[A-Za-z0-9_-]+$/.test(value)) {
    return;
  }

  try {
    const decoded: unknown = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
    return Array.isArray(decoded) ? decoded : undefined;
  } catch {
    return;
  }
}

export function conversationId(identity: ConversationIdentity): string {
  return encodeOpaque([identity.accountId, identity.phoneNumberId, identity.peer.kind, identity.peer.value]);
}

export function parseConversationId(value: string): ConversationIdentity | undefined {
  const parts = decodeOpaque(value);
  if (parts?.length !== 4) {
    return;
  }

  const [accountId, phoneNumberId, kind, peer] = parts;
  if (typeof accountId !== 'string' || !accountId || accountId.length > 64 ||
      typeof phoneNumberId !== 'string' || !phoneNumberId || phoneNumberId.length > 64 ||
      (kind !== 'bsuid' && kind !== 'phone') ||
      typeof peer !== 'string' || !peer || peer.length > (kind === 'phone' ? 32 : 128)) {
    return;
  }

  return { accountId, phoneNumberId, peer: { kind, value: peer } };
}

export function parseRowId(value: unknown): bigint | undefined {
  if (typeof value !== 'string' || !/^[1-9]\d{0,18}$/.test(value)) {
    return;
  }

  const rowId = BigInt(value);
  return rowId <= maxRowId ? rowId : undefined;
}

export function parseListCursor(value: string): { snapshot: bigint; before: bigint } | undefined {
  const parts = decodeOpaque(value);
  if (parts?.length !== 2) {
    return;
  }
  const snapshot = parseRowId(parts[0]);
  const before = parseRowId(parts[1]);
  if (snapshot && before && before <= snapshot) {
    return { snapshot, before };
  }
}
