const configuredApiBase = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim().replace(/\/$/, '');
const apiBase = configuredApiBase || (import.meta.env.DEV ? '' : 'https://crm.dulcetentaciongt.com');
const sessionStorageKey = 'crm-admin-session';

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
export interface AgentState {
  status: 'enabled' | 'paused' | 'disabled';
  isResponding: boolean;
  pausedAt: string | null;
  resumedAt: string | null;
  permanentlyDisabledAt: string | null;
  contextResetAfterRowId: string | null;
}
export interface AgentTraceEvent {
  id: string;
  jobId: string | null;
  event: string;
  level: 'INFO' | 'WARNING' | 'ERROR';
  summary: string;
  details: Record<string, unknown> | null;
  createdAt: string;
}
export interface Conversation {
  id: string;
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
export interface CustomerOrder {
  id: string;
  reference: string;
  customerName: string;
  peerPhone: string | null;
  requestedAt: string;
  fulfillment: string;
  deliveryAddress: string | null;
  total: number;
  customerNotes: string | null;
  status: string;
  paymentStatus: string;
  registeredAt: string | null;
  items: Array<{ id: string; name: string; quantity: number; lineTotal: number }>;
}
export interface AgentToolSettings {
  send_catalog_image: boolean;
  create_customer_order: boolean;
  request_human_handoff: true;
}
export interface AgentToolParameter {
  name: string;
  type: 'string' | 'number' | 'integer' | 'boolean' | 'enum';
  description: string;
  required: boolean;
  enumValues: string[];
}
export type AgentCustomToolAction =
  | { type: 'send_message'; textTemplate: string }
  | { type: 'send_image'; imageUrlTemplate: string }
  | { type: 'send_message_with_image'; imageUrlTemplate: string; captionTemplate: string }
  | { type: 'http_request'; method: 'GET' | 'POST' | 'PUT' | 'PATCH'; url: string; headers: Array<{ name: string; value: string }>; bodyTemplate: string | null };
export interface AgentCustomTool {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  parameters: AgentToolParameter[];
  action: AgentCustomToolAction;
}
export interface AgentMenuProduct {
  code: string;
  category: string;
  name: string;
  price: number;
  kind: 'cake' | 'regular' | 'instant';
  enabled: boolean;
  chocolateBreadAllowed: boolean;
  mediaUrls: string[];
  metaProductRetailerId: string | null;
}
export interface AgentConfiguration {
  version: number;
  model: string;
  instructions: string;
  operationalRules: string;
  knowledge: string;
  menuImageUrl: string | null;
  menuItems: AgentMenuProduct[];
  menuCategories: string[];
  tools: AgentToolSettings;
  customTools: AgentCustomTool[];
  updatedBy: string | null;
  updatedAt: string;
}
export interface AgentConfigurationRevision {
  version: number;
  model: string;
  updatedBy: string | null;
  createdAt: string;
}
export interface AgentTestModeSettings { enabled: boolean; phoneNumber: string }
export type AgentConfigurationInput = Pick<AgentConfiguration, 'model' | 'instructions' | 'operationalRules' | 'knowledge' | 'menuImageUrl' | 'menuItems' | 'menuCategories' | 'tools' | 'customTools'>;
export interface AdminAssistantMessage { role: 'user' | 'assistant'; content: string }
export interface MetaCatalogProduct { retailer_id: string; name: string; image_url?: string; price?: string; currency?: string; availability?: string }
export interface DashboardStats {
  range: { days: number; from: string; to: string };
  conversations: number;
  messages: { incoming: number; agent: number; human: number };
  responseTime: { agentAverageSeconds: number | null; humanAverageSeconds: number | null };
  pipeline: Record<'IN_PROGRESS' | 'QUOTED' | 'WAITING_CUSTOMER' | 'ORDER_DRAFT' | 'WON' | 'LOST' | 'PERSONAL', number>;
  orders: Record<'PLACED' | 'PENDING_PAYMENT' | 'NEEDS_HUMAN' | 'CANCELLED', number> & { registered: number; lostOpportunities: number };
}
export interface MarketingConsent { threadKey: string; optedIn: boolean; source: string | null; updatedAt: string | null }
export type DynamicCampaignSegmentCriteria = { terms: string[]; match: 'ANY' | 'ALL'; periodDays: number }
export type CampaignSegmentCriteria = DynamicCampaignSegmentCriteria | { mode: 'MANUAL' }
export interface CampaignSegment { id: string; name: string; description: string | null; criteria: CampaignSegmentCriteria; mode: 'MANUAL' | 'DYNAMIC'; memberCount: number; createdAt: string }
export interface CampaignSegmentContact { threadKey: string; displayName: string; peerPhone: string | null; optedIn: boolean }
export interface MetaMessageTemplate { id: string; name: string; language: string; category: string; status: string; quality: string | null; components: unknown }
export interface WhatsAppCampaign { id: string; name: string; status: string; scheduledAt: string | null; sentCount: number; failedCount: number; deliveredCount: number; respondedCount: number; convertedCount: number; attributedRevenue: number; costPerMessageCents: number; recipientCounts: Record<string, number>; template: { name: string; language: string; category: string; status: string }; segment: { name: string } }
export interface CampaignCapacity { tier: string; limit: number; used: number; reserve: number; available: number; windowHours: number }

export function readSession() { return window.sessionStorage.getItem(sessionStorageKey); }
export function storeSession(token: string) { window.sessionStorage.setItem(sessionStorageKey, token); }
export function clearSession() { window.sessionStorage.removeItem(sessionStorageKey); }

async function request<T>(path: string, init: RequestInit = {}, token?: string): Promise<T> {
  const session = token === undefined ? readSession() : token;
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
  if (!response.ok) throw new Error(typeof body.message === 'string' ? body.message : `Error de API (${response.status})`);
  return body as T;
}

export const api = {
  login: (email: string, password: string) => request<{ token: string; user: { id: string; email: string; role: 'ADMIN' } }>(
    '/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }, '',
  ),
  me: () => request<{ id: string; email: string; role: 'ADMIN' }>('/auth/me'),
  logout: () => request<void>('/auth/logout', { method: 'POST' }),
  conversations: () => request<ApiPage<Conversation>>('/conversations?limit=100'),
  messages: (id: string, cursor?: string) => request<ApiPage<ConversationMessage>>(`/conversations/${encodeURIComponent(id)}/messages?limit=50${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`),
  activities: (id: string) => request<ApiPage<ConversationActivity>>(`/conversations/${encodeURIComponent(id)}/activities?limit=100`),
  pipeline: () => request<{ items: PipelineCard[]; hasMore: boolean }>('/pipeline'),
  dashboardStats: (days: 7 | 30 | 90 = 30) => request<DashboardStats>(`/dashboard/stats?days=${days}`),
  movePipeline: (id: string, stage: PipelineStage, lostReason: PipelineLostReason | null = null) => request<{ status: string; stage: PipelineStage }>(`/conversations/${encodeURIComponent(id)}/pipeline`, {
    method: 'PATCH', body: JSON.stringify({ stage, lostReason, note: null }),
  }),
  deletePipeline: (id: string) => request<void>(`/conversations/${encodeURIComponent(id)}/pipeline`, { method: 'DELETE' }),
  agentTrace: (id: string, before?: string) => request<ApiPage<AgentTraceEvent>>(`/conversations/${encodeURIComponent(id)}/agent/trace?limit=100${before ? `&before=${encodeURIComponent(before)}` : ''}`),
  mediaBlob: async (conversationId: string, wamid: string) => {
    const token = readSession();
    const response = await fetch(`${apiBase}/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(wamid)}/media`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!response.ok) throw new Error('No se pudo cargar el archivo');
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
  markRead: (id: string, wamid: string) => request<{ status: string }>(`/conversations/${encodeURIComponent(id)}/read`, {
    method: 'POST', body: JSON.stringify({ wamid }),
  }),
  orders: (view: 'pending' | 'registered') => request<{ items: CustomerOrder[] }>(`/orders?view=${view}`),
  registerOrder: (id: string) => request<CustomerOrder>(`/orders/${encodeURIComponent(id)}/register`, { method: 'PATCH' }),
  uploadProductMedia: async (file: File): Promise<{ url: string }> => {
    const token = readSession();
    const response = await fetch(`${apiBase}/admin/agent/product-media`, {
      method: 'POST',
      headers: { 'Content-Type': file.type, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: await file.arrayBuffer(),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(typeof body.message === 'string' ? body.message : `Error de API (${response.status})`);
    return body as { url: string };
  },
  agentConfiguration: () => request<{ current: AgentConfiguration; history: AgentConfigurationRevision[] }>('/admin/agent/config'),
  agentTestChat: (configuration: AgentConfigurationInput, messages: AdminAssistantMessage[]) => request<{ reply: string }>('/admin/agent/test-chat', {
    method: 'POST', body: JSON.stringify({ configuration, messages }),
  }),
  metaCatalogProducts: () => request<{ catalogId: string; products: MetaCatalogProduct[] }>('/admin/meta/catalog-products'),
  agentTestMode: () => request<AgentTestModeSettings>('/admin/agent/test-mode'),
  saveAgentTestMode: (settings: AgentTestModeSettings) => request<AgentTestModeSettings>('/admin/agent/test-mode', {
    method: 'PUT', body: JSON.stringify(settings),
  }),
  publishAgentConfiguration: (expectedVersion: number, input: AgentConfigurationInput) => request<{ current: AgentConfiguration; history: AgentConfigurationRevision[] }>('/admin/agent/config', {
    method: 'PUT', body: JSON.stringify({ expectedVersion, ...input }),
  }),
  restoreAgentConfiguration: (version: number, expectedVersion: number) => request<{ current: AgentConfiguration; history: AgentConfigurationRevision[] }>(
    `/admin/agent/config/versions/${version}/restore`, { method: 'POST', body: JSON.stringify({ expectedVersion }) },
  ),
  openAiKeyStatus: () => request<{ configured: boolean; savedInDashboard: boolean }>('/admin/agent/openai-key'),
  saveOpenAiKey: (apiKey: string) => request<{ configured: boolean; savedInDashboard: boolean }>('/admin/agent/openai-key', {
    method: 'PUT', body: JSON.stringify({ apiKey }),
  }),
  clearOpenAiKey: () => request<{ configured: boolean; savedInDashboard: boolean }>('/admin/agent/openai-key', { method: 'DELETE' }),
  agentAssistant: (messages: AdminAssistantMessage[], conversationId: string | null = null) => request<{ reply: string; configuration: AgentConfigurationInput | null; summary?: string | null }>('/admin/agent/assistant', {
    method: 'POST', body: JSON.stringify({ messages, conversationId }),
  }),
  campaignTemplates: () => request<{ items: MetaMessageTemplate[] }>('/campaigns/templates'),
  campaignCapacity: () => request<CampaignCapacity>('/campaigns/capacity'),
  syncCampaignTemplates: () => request<{ synced: number }>('/campaigns/templates/sync', { method: 'POST' }),
  campaignSegments: () => request<{ items: CampaignSegment[] }>('/campaigns/segments'),
  createManualCampaignSegment: (name: string) => request<CampaignSegment>('/campaigns/segments', { method: 'POST', body: JSON.stringify({ name, mode: 'MANUAL' }) }),
  campaignSegmentContacts: (id: string) => request<{ items: CampaignSegmentContact[] }>(`/campaigns/segments/${encodeURIComponent(id)}/contacts`),
  addCampaignSegmentContact: (id: string, input: { name: string; phone: string; optedIn: boolean; consentSource?: string }) => request<CampaignSegmentContact>(`/campaigns/segments/${encodeURIComponent(id)}/contacts`, { method: 'POST', body: JSON.stringify(input) }),
  removeCampaignSegmentContact: (id: string, threadKey: string) => request<void>(`/campaigns/segments/${encodeURIComponent(id)}/contacts/${encodeURIComponent(threadKey)}`, { method: 'DELETE' }),
  previewCampaignSegment: (criteria: DynamicCampaignSegmentCriteria) => request<{ count: number; items: Array<{ threadKey: string; displayName: string; peerPhone: string | null }> }>('/campaigns/segments/preview', { method: 'POST', body: JSON.stringify({ criteria }) }),
  suggestCampaignSegment: (description: string) => request<{ criteria: DynamicCampaignSegmentCriteria }>('/campaigns/segments/suggest', { method: 'POST', body: JSON.stringify({ description }) }),
  createCampaignSegment: (name: string, criteria: Exclude<CampaignSegmentCriteria, { mode: 'MANUAL' }>) => request<CampaignSegment & { previewCount: number }>('/campaigns/segments', { method: 'POST', body: JSON.stringify({ name, criteria }) }),
  deleteCampaignSegment: (id: string) => request<void>(`/campaigns/segments/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  campaigns: () => request<{ items: WhatsAppCampaign[] }>('/campaigns'),
  createCampaign: (input: { name: string; templateId: string; segmentId: string; variables: string[]; headerImageUrl?: string; costPerMessageQ: number }) => request<{ id: string; status: string }>('/campaigns', { method: 'POST', body: JSON.stringify(input) }),
  previewCampaign: (id: string) => request<{ count: number; suppressedByFrequencyCap: number; suppressedWithoutPhone: number; items: Array<{ threadKey: string; displayName: string; peerPhone: string | null }> }>(`/campaigns/${encodeURIComponent(id)}/preview`),
  scheduleCampaign: (id: string, scheduledAt: string) => request<{ id: string; status: string; scheduledAt: string; recipients: number; suppressedByFrequencyCap: number; suppressedWithoutPhone: number }>(`/campaigns/${encodeURIComponent(id)}/schedule`, { method: 'POST', body: JSON.stringify({ scheduledAt }) }),
  updateCampaign: (id: string, action: 'pause' | 'resume' | 'cancel') => request<{ id: string; status: string }>(`/campaigns/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ action }) }),
  marketingConsent: (threadKey: string) => request<MarketingConsent>(`/campaigns/contacts/${encodeURIComponent(threadKey)}/consent`),
  setMarketingConsent: (threadKey: string, optedIn: boolean, source: string) => request<MarketingConsent>(`/campaigns/contacts/${encodeURIComponent(threadKey)}/consent`, { method: 'PATCH', body: JSON.stringify({ optedIn, source }) }),
};
