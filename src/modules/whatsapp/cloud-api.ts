import type { SendText } from '../conversations/send-conversation-message.ts';

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function createWhatsAppTextSender(accessToken: string, request: typeof fetch = fetch): SendText {
  return async ({ phoneNumberId, peer }, text) => {
    if (!/^\d+$/.test(phoneNumberId)) {
      return { kind: 'rejected' };
    }

    const recipient = peer.kind === 'bsuid' ? { recipient: peer.value } : { to: peer.value };
    try {
      const response = await request(`https://graph.facebook.com/v27.0/${phoneNumberId}/messages`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          ...recipient,
          type: 'text',
          text: { body: text },
        }),
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
      });

      const body: unknown = await response.json().catch(() => undefined);
      if (!response.ok) {
        if (response.status >= 500) {
          return { kind: 'unknown' };
        }
        const providerCode = isObject(body) && isObject(body.error) && typeof body.error.code === 'number'
          ? body.error.code
          : undefined;
        return { kind: 'rejected', providerCode };
      }

      const message: unknown = isObject(body) && Array.isArray(body.messages) ? body.messages[0] : undefined;
      if (isObject(message) && typeof message.id === 'string' && message.id.startsWith('wamid.') && message.id.length <= 512) {
        return { kind: 'accepted', wamid: message.id };
      }
    } catch {
      // A timeout or connection failure can occur after Meta accepted the request.
    }

    return { kind: 'unknown' };
  };
}
