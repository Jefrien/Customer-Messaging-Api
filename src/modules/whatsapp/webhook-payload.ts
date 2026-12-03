import type { ConversationEvent, JsonObject, JsonValue } from '../conversations/conversation-event.ts';

function isObject(value: JsonValue | undefined): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function identifier(value: JsonValue | undefined): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function timestamp(value: JsonValue | undefined): Date | null {
  if (typeof value !== 'string' || !/^\d{1,12}$/.test(value)) {
    return null;
  }
  const seconds = Number(value);
  return seconds <= 253402300799 ? new Date(seconds * 1000) : null;
}

function parseMessage(
  payload: JsonValue,
  accountId: string,
  phoneNumberId: string,
  echo: boolean,
  contacts: JsonValue[],
): ConversationEvent | undefined {
  if (!isObject(payload)) {
    return;
  }

  const id = identifier(payload.id);
  const type = identifier(payload.type);
  if (!id || !type) {
    return;
  }

  const identity = { accountId, phoneNumberId, id, timestamp: timestamp(payload.timestamp), payload };
  if (echo && (type === 'edit' || type === 'revoke')) {
    const details = payload[type];
    const originalId = isObject(details) && identifier(details.original_message_id);
    if (!originalId) {
      return;
    }
    return { ...identity, kind: 'change', change: type === 'edit' ? 'EDIT' : 'REVOKE', originalId };
  }

  const peerPhone = identifier(echo ? payload.to : payload.from)?.replace(/^\+/, '') ?? null;
  const peerUserId = identifier(echo ? payload.to_user_id : payload.from_user_id);
  if (!peerPhone && !peerUserId) {
    return;
  }

  const profileName = echo ? null : contacts.flatMap((contact) => {
    if (!isObject(contact) || !isObject(contact.profile)) return [];
    const name = identifier(contact.profile.name)?.trim();
    const waId = identifier(contact.wa_id)?.replace(/^\+/, '');
    if (!name || name.length > 160 || (waId && waId !== peerPhone && waId !== peerUserId)) return [];
    return [{ name, waId }];
  }).find(({ waId }) => waId === peerPhone || waId === peerUserId)?.name ?? null;

  return {
    kind: 'message',
    message: {
      ...identity,
      origin: echo ? 'WHATSAPP_BUSINESS_APP' : 'CUSTOMER',
      type,
      peerPhone,
      peerUserId,
      peerParentUserId: identifier(echo ? payload.to_parent_user_id : payload.from_parent_user_id),
      profileName,
    },
  };
}

export function parseEvents(body: JsonValue): ConversationEvent[] | undefined {
  if (!isObject(body) || body.object !== 'whatsapp_business_account' || !Array.isArray(body.entry)) {
    return;
  }

  const events: ConversationEvent[] = [];
  for (const entry of body.entry) {
    if (!isObject(entry) || typeof entry.id !== 'string' || !Array.isArray(entry.changes)) {
      return;
    }

    const accountId = entry.id;
    for (const change of entry.changes) {
      if (!isObject(change) || typeof change.field !== 'string' || change.value === undefined) {
        return;
      }

      const { field, value } = change;
      const echo = field === 'smb_message_echoes';
      if (!echo && (field !== 'messages' || !isObject(value) ||
          (!('messages' in value) && !('statuses' in value)))) {
        events.push({ kind: 'event', accountId, field, value });
        continue;
      }

      if (!isObject(value) || !isObject(value.metadata) || typeof value.metadata.phone_number_id !== 'string') {
        return;
      }

      const phoneNumberId = value.metadata.phone_number_id;
      const messages = echo ? value.message_echoes : value.messages ?? [];
      const statuses = echo ? [] : value.statuses ?? [];
      const contacts = !echo && Array.isArray(value.contacts) ? value.contacts : [];
      if (!Array.isArray(messages) || !Array.isArray(statuses)) {
        return;
      }

      for (const payload of messages) {
        const event = parseMessage(payload, accountId, phoneNumberId, echo, contacts);
        if (!event) {
          return;
        }
        events.push(event);
      }

      for (const payload of statuses) {
        if (!isObject(payload) || typeof payload.id !== 'string' || typeof payload.status !== 'string') {
          return;
        }
        events.push({
          kind: 'status',
          accountId,
          phoneNumberId,
          id: payload.id,
          status: payload.status,
          timestamp: timestamp(payload.timestamp),
          payload,
        });
      }
    }
  }

  return events;
}
