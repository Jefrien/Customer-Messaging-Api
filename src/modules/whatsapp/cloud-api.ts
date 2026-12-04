import type { ConversationIdentity } from '../conversations/conversation-reader.ts';
import type { SendText, SendTextResult } from '../conversations/send-conversation-message.ts';

export type SendImage = (
  identity: ConversationIdentity,
  imageUrl: string,
  caption: string,
  signal: AbortSignal,
) => Promise<SendTextResult>;

export type SendCatalogProduct = (
  identity: ConversationIdentity,
  catalogId: string,
  retailerId: string,
  bodyText: string,
  signal: AbortSignal,
) => Promise<SendTextResult>;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function metaErrorLogFields(body: unknown) {
  if (!isObject(body) || !isObject(body.error)) return {};
  const error = body.error;
  return {
    ...(typeof error.code === 'number' ? { providerCode: error.code } : {}),
    ...(typeof error.error_subcode === 'number' ? { providerSubcode: error.error_subcode } : {}),
    ...(typeof error.type === 'string' ? { providerType: error.type.slice(0, 120) } : {}),
    ...(typeof error.message === 'string' ? { providerMessage: error.message.slice(0, 500) } : {}),
    ...(typeof error.error_user_title === 'string' ? { providerTitle: error.error_user_title.slice(0, 200) } : {}),
    ...(typeof error.error_user_msg === 'string' ? { providerUserMessage: error.error_user_msg.slice(0, 500) } : {}),
    ...(typeof error.fbtrace_id === 'string' ? { fbtraceId: error.fbtrace_id.slice(0, 100) } : {}),
  };
}

function postMessage(
  request: typeof fetch,
  accessToken: string,
  phoneNumberId: string,
  payload: Record<string, unknown>,
  signal?: AbortSignal,
) {
  return request(`https://graph.facebook.com/v27.0/${phoneNumberId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', ...payload }),
    redirect: 'error',
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(10_000)]) : AbortSignal.timeout(10_000),
  });
}

export function createWhatsAppTextSender(accessToken: string, request: typeof fetch = fetch): SendText {
  return async ({ phoneNumberId, peer }, text, signal) => {
    if (!/^\d+$/.test(phoneNumberId)) {
      return { kind: 'rejected' };
    }

    const recipient = peer.kind === 'bsuid' ? { recipient: peer.value } : { to: peer.value };
    try {
      const response = await postMessage(request, accessToken, phoneNumberId, {
        recipient_type: 'individual',
        ...recipient,
        type: 'text',
        text: { body: text },
      }, signal);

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

export function createWhatsAppImageSender(accessToken: string, request: typeof fetch = fetch): SendImage {
  return async ({ phoneNumberId, peer }, imageUrl, caption, signal) => {
    let usesHttps = false;
    try {
      usesHttps = new URL(imageUrl).protocol === 'https:';
    } catch {
      return { kind: 'rejected' };
    }
    if (!/^\d+$/.test(phoneNumberId) || !usesHttps) {
      return { kind: 'rejected' };
    }

    const recipient = peer.kind === 'bsuid' ? { recipient: peer.value } : { to: peer.value };
    try {
      const response = await postMessage(request, accessToken, phoneNumberId, {
        recipient_type: 'individual',
        ...recipient,
        type: 'image',
        image: { link: imageUrl, caption },
      }, signal);

      const body: unknown = await response.json().catch(() => undefined);
      if (!response.ok) {
        if (response.status >= 500) return { kind: 'unknown' };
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

export function createWhatsAppCatalogProductSender(accessToken: string, request: typeof fetch = fetch): SendCatalogProduct {
  return async ({ phoneNumberId, peer }, catalogId, retailerId, bodyText, signal) => {
    if (!/^\d+$/.test(phoneNumberId) || !/^\d+$/.test(catalogId) || !retailerId || retailerId.length > 100 || [...bodyText].length > 1024) {
      return { kind: 'rejected' };
    }
    const recipient = peer.kind === 'bsuid' ? { recipient: peer.value } : { to: peer.value };
    try {
      const response = await postMessage(request, accessToken, phoneNumberId, {
        recipient_type: 'individual', ...recipient, type: 'interactive',
        interactive: { type: 'product', body: { text: bodyText }, action: { catalog_id: catalogId, product_retailer_id: retailerId } },
      }, signal);
      const body: unknown = await response.json().catch(() => undefined);
      if (!response.ok) {
        console.warn('Meta catalog product send rejected', {
          status: response.status, phoneNumberId, catalogId, retailerId,
          ...metaErrorLogFields(body),
        });
        if (response.status >= 500) return { kind: 'unknown' };
        const providerCode = isObject(body) && isObject(body.error) && typeof body.error.code === 'number' ? body.error.code : undefined;
        return { kind: 'rejected', providerCode };
      }
      const message: unknown = isObject(body) && Array.isArray(body.messages) ? body.messages[0] : undefined;
      if (isObject(message) && typeof message.id === 'string' && message.id.startsWith('wamid.') && message.id.length <= 512) {
        console.info('Meta accepted catalog product message', { phoneNumberId, catalogId, retailerId, wamid: message.id });
        return { kind: 'accepted', wamid: message.id };
      }
      console.warn('Meta catalog product send returned an unexpected response', {
        phoneNumberId, catalogId, retailerId, responseType: isObject(body) ? Object.keys(body).slice(0, 20) : typeof body,
      });
    } catch (error) {
      console.warn('Meta catalog product send request failed before a response was confirmed', {
        phoneNumberId, catalogId, retailerId,
        errorName: error instanceof Error ? error.name : 'UnknownError',
      });
      /* The request may time out after Meta accepts it. */
    }
    return { kind: 'unknown' };
  };
}

export function createWhatsAppReadReceiptSender(accessToken: string, request: typeof fetch = fetch) {
  return async (phoneNumberId: string, wamid: string, typing: boolean): Promise<boolean> => {
    if (!/^\d+$/.test(phoneNumberId)) {
      return false;
    }

    try {
      const response = await postMessage(request, accessToken, phoneNumberId, {
        status: 'read',
        message_id: wamid,
        ...(typing ? { typing_indicator: { type: 'text' } } : {}),
      });
      const body: unknown = await response.json();
      return response.ok && isObject(body) && body.success === true;
    } catch {
      return false;
    }
  };
}
