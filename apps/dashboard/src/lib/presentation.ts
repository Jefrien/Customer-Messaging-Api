import type { Conversation, ConversationMessage } from './api';

export function initials(value: string) {
  return value.trim().split(/[\s@]+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? '').join('') || 'C';
}

export function agentTestStorageKey(userId: string) { return `crm-agent-test:${userId}`; }

export function timeLabel(value: string | null) {
  if (!value) return '';
  const date = new Date(value);
  return date.toDateString() === new Date().toDateString()
    ? date.toLocaleTimeString('es-GT', { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString('es-GT', { day: '2-digit', month: 'short' });
}

export function messageText(message: ConversationMessage | Conversation['latestMessage']) {
  const text = message.payload.text;
  if (typeof text === 'object' && text !== null && !Array.isArray(text)) {
    const body = (text as Record<string, unknown>).body;
    if (typeof body === 'string') return body;
  }
  if (typeof message.payload.body === 'string') return message.payload.body;
  const interactive = message.payload.interactive;
  if (typeof interactive === 'object' && interactive !== null && !Array.isArray(interactive)) {
    const body = (interactive as Record<string, unknown>).body;
    if (typeof body === 'object' && body !== null && !Array.isArray(body) && typeof (body as Record<string, unknown>).text === 'string') {
      return `Producto del catálogo · ${(body as Record<string, string>).text}`;
    }
  }
  const labels: Record<string, string> = { image: 'Imagen', audio: 'Nota de voz', video: 'Video', document: 'Documento', sticker: 'Sticker' };
  return labels[message.type] ?? 'Mensaje';
}
