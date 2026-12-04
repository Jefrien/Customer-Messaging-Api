import type { Conversation, ConversationMessage, CustomerOrder } from './api';

export function messageText(message: ConversationMessage | Conversation['latestMessage']) {
  const payload = message.payload as Record<string, unknown>;
  const direct = payload.text;
  if (direct && typeof direct === 'object' && 'body' in direct && typeof direct.body === 'string') return direct.body;
  if (typeof payload.body === 'string') return payload.body;
  const interactive = payload.interactive;
  if (typeof interactive === 'object' && interactive !== null && !Array.isArray(interactive)) {
    const body = (interactive as Record<string, unknown>).body;
    if (typeof body === 'object' && body !== null && !Array.isArray(body) && typeof (body as Record<string, unknown>).text === 'string') {
      return `Producto del catálogo · ${(body as Record<string, string>).text}`;
    }
  }
  if (message.type === 'image') return '📷 Imagen';
  if (message.type === 'audio') return '🎤 Nota de voz';
  if (message.type === 'video') return '🎬 Video';
  if (message.type === 'document') return '📎 Documento';
  return 'Mensaje';
}

export function initials(value: string) {
  const words = value.replace(/\D/g, '') ? [value] : value.trim().split(/\s+/);
  return words.slice(0, 2).map((part) => part[0]?.toUpperCase() ?? '').join('') || 'C';
}

export function formatTime(value: string | null) {
  if (!value) return '';
  const date = new Date(value);
  const today = new Date();
  return date.toDateString() === today.toDateString()
    ? date.toLocaleTimeString('es-GT', { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString('es-GT', { day: '2-digit', month: 'short' });
}

export function orderDate(value: string) {
  return new Date(value).toLocaleString('es-GT', { dateStyle: 'medium', timeStyle: 'short' });
}

export function mediaDetails(message: ConversationMessage) {
  const value = message.payload[message.type];
  const media = typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
  const link = message.type === 'image' && message.origin !== 'CUSTOMER' && typeof media.link === 'string' && media.link.startsWith('https://')
    ? media.link
    : null;
  return {
    id: typeof media.id === 'string' ? media.id : null,
    link,
    caption: typeof media.caption === 'string' ? media.caption : '',
  };
}

export type { CustomerOrder };
