import { readSession } from './session';

const configuredApiBase = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim().replace(/\/$/, '');
// In local Vite development, same-origin requests go through the dev-server proxy.
const apiBase = configuredApiBase || (import.meta.env.DEV ? '' : 'https://crm.dulcetentaciongt.com');

export interface ApiPage<T> { items: T[]; nextCursor: string | null }
export interface ConversationMessage {
  wamid: string;
  origin: 'CUSTOMER' | 'WHATSAPP_BUSINESS_APP' | 'CLOUD_API';
  type: string;
  sentAt: string | null;
  receivedAt: string;
  payload: Record<string, unknown>;
  deliveryStatus: { status: string; occurredAt: string | null } | null;
}
export interface Conversation {
  id: string;
  accountId: string;
  phoneNumberId: string;
  peerPhone: string | null;
  peerUserId: string | null;
  metaName: string | null;
  customName: string | null;
  displayName: string;
  unread: boolean;
  latestMessage: Omit<ConversationMessage, 'deliveryStatus'>;
  agentStatus: AgentState | null;
  pipelineStage: PipelineStage;
}
export type PipelineStage = 'NEW' | 'IN_PROGRESS' | 'QUOTED' | 'WAITING_CUSTOMER' | 'ORDER_DRAFT' | 'WON' | 'LOST' | 'PERSONAL';
export type PipelineLostReason = 'NO_RESPONSE' | 'PRICE' | 'DATE_UNAVAILABLE' | 'BOUGHT_ELSEWHERE' | 'NOT_INTERESTED' | 'OTHER';
export interface PipelineCard extends Conversation {
  stage: PipelineStage;
  lostReason: PipelineLostReason | null;
  lastActivityAt: string;
  updatedAt: string;
}
export interface ConversationActivity {
  id: string;
  actor: 'AGENT' | 'STAFF' | 'SYSTEM';
  event: string;
  summary: string;
  details: Record<string, unknown> | null;
  createdAt: string;
}
export interface AgentState {
  status: 'enabled' | 'paused' | 'disabled';
  isResponding: boolean;
  pausedAt: string | null;
  resumedAt: string | null;
  permanentlyDisabledAt: string | null;
  contextResetAfterRowId: string | null;
}

export interface CustomerOrder {
  id: string;
  reference: string;
  customerName: string;
  peerPhone: string | null;
  requestedAt: string;
  fulfillment: string;
  deliveryAddress: string | null;
  subtotal: number;
  total: number;
  customerNotes: string | null;
  status: string;
  paymentStatus: string;
  registeredAt: string | null;
  createdAt: string;
  items: Array<{ id: string; name: string; quantity: number; unitPrice: number; lineTotal: number; options: unknown }>;
}

async function request<T>(path: string, init: RequestInit = {}, token?: string): Promise<T> {
  const session = token ?? await readSession();
  const response = await fetch(`${apiBase}${path}`, {
    ...init,
    headers: {
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(session ? { Authorization: `Bearer ${session}` } : {}),
      ...init.headers,
    },
  });
  if (response.status === 204) return undefined as T;
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = typeof body.message === 'string' ? body.message : `Error de API (${response.status})`;
    throw new Error(error);
  }
  return body as T;
}

export const api = {
  login: (email: string, password: string) => request<{ token: string; expiresAt: string; user: { id: string; email: string; role: 'ADMIN' } }>(
    '/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }, '',
  ),
  me: () => request<{ id: string; email: string; role: 'ADMIN' }>('/auth/me'),
  logout: () => request<void>('/auth/logout', { method: 'POST' }),
  conversations: () => request<ApiPage<Conversation>>('/conversations?limit=50'),
  messages: (id: string, cursor?: string) => request<ApiPage<ConversationMessage>>(`/conversations/${encodeURIComponent(id)}/messages?limit=50${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`),
  activities: (id: string) => request<ApiPage<ConversationActivity>>(`/conversations/${encodeURIComponent(id)}/activities?limit=100`),
  pipeline: () => request<{ items: PipelineCard[]; hasMore: boolean }>('/pipeline'),
  movePipeline: (id: string, stage: PipelineStage, lostReason: PipelineLostReason | null = null) => request<{ status: string; stage: PipelineStage }>(`/conversations/${encodeURIComponent(id)}/pipeline`, {
    method: 'PATCH', body: JSON.stringify({ stage, lostReason, note: null }),
  }),
  deletePipeline: (id: string) => request<void>(`/conversations/${encodeURIComponent(id)}/pipeline`, { method: 'DELETE' }),
  mediaBlob: async (conversationId: string, wamid: string): Promise<Blob> => {
    const token = await readSession();
    const response = await fetch(`${apiBase}/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(wamid)}/media`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(typeof body.message === 'string' ? body.message : 'No se pudo cargar el archivo');
    }
    return response.blob();
  },
  send: (id: string, text: string) => request<{ wamid: string; status: string }>(`/conversations/${encodeURIComponent(id)}/messages`, { method: 'POST', body: JSON.stringify({ text }) }),
  agent: (id: string) => request<AgentState>(`/conversations/${encodeURIComponent(id)}/agent`),
  pauseAgent: (id: string) => request<AgentState>(`/conversations/${encodeURIComponent(id)}/agent/pause`, { method: 'POST' }),
  setContactAgentDisabled: (id: string, disabled: boolean) => request<AgentState>(`/conversations/${encodeURIComponent(id)}/agent/contact-setting`, { method: 'PATCH', body: JSON.stringify({ disabled }) }),
  resumeAgent: (id: string) => request<AgentState>(`/conversations/${encodeURIComponent(id)}/agent`, { method: 'POST' }),
  resetContext: (id: string) => request<AgentState>(`/conversations/${encodeURIComponent(id)}/agent/context/reset`, { method: 'POST' }),
  setContactName: (id: string, name: string | null) => request<{ metaName: string | null; customName: string | null; displayName: string }>(
    `/conversations/${encodeURIComponent(id)}/contact`, { method: 'PATCH', body: JSON.stringify({ name }) },
  ),
  markRead: (id: string, wamid: string) => request<{ wamid: string; status: string; metaConfirmed: boolean }>(
    `/conversations/${encodeURIComponent(id)}/read`, { method: 'POST', body: JSON.stringify({ wamid }) },
  ),
  orders: (view: 'pending' | 'registered') => request<{ items: CustomerOrder[] }>(`/orders?view=${view}`),
  registerOrder: (id: string) => request<CustomerOrder>(`/orders/${encodeURIComponent(id)}/register`, { method: 'PATCH' }),
  agentTestMode: () => request<{ enabled: boolean; phoneNumber: string }>('/admin/agent/test-mode'),
  saveAgentTestMode: (settings: { enabled: boolean; phoneNumber: string }) => request<{ enabled: boolean; phoneNumber: string }>('/admin/agent/test-mode', {
    method: 'PUT', body: JSON.stringify(settings),
  }),
  registerPushDevice: (token: string, platform: 'ANDROID' | 'IOS') => request<void>('/notifications/devices', {
    method: 'POST', body: JSON.stringify({ token, platform }),
  }),
  removePushDevice: (token: string) => request<void>('/notifications/devices', {
    method: 'DELETE', body: JSON.stringify({ token }),
  }),
};
