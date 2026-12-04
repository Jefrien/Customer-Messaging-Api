import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Activity, ArrowLeft, BookOpen, Bot, Check, CheckCheck,
  FileText, Image as ImageIcon, MessageCircle,
  MessageSquare, MoreHorizontal, Package, Pencil, Phone, Plus, RotateCcw, Search, Send, ShieldCheck, Sparkles,
  UserRound, Users, WandSparkles, X,
} from 'lucide-react';
import {
  api, clearSession, readSession, type AdminAssistantMessage, type AgentConfiguration, type AgentConfigurationInput, type AgentConfigurationRevision, type AgentMenuProduct, type AgentCustomTool,
  type AgentState, type AgentTraceEvent, type Conversation, type ConversationActivity, type ConversationMessage, type CustomerOrder, type PipelineCard, type PipelineLostReason, type PipelineStage,
} from './lib/api';
import { ConversationMedia } from './components/ConversationMedia';
import { EmptyState } from './components/EmptyState';
import { MenuProductDrawer } from './components/MenuProductDrawer';
import { CustomToolEditor } from './components/CustomToolEditor';
import { pipelineLostReasons, pipelineStages } from './lib/pipeline-metadata';
import type { PipelineBoard as PipelineBoardType } from './pages/PipelinePage';
import type { InternalActivity as InternalActivityType } from './pages/PipelinePage';
import type { AdminUser } from './pages/LoginPage';
import type { OrderView } from './pages/OrdersPage';
import { DashboardNavigation, type DashboardSection } from './components/DashboardNavigation';
import { agentTestStorageKey, initials, messageText, timeLabel } from './lib/presentation';

const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const LoginPage = lazy(() => import('./pages/LoginPage').then((module) => ({ default: module.LoginPage })));
const ContactsPage = lazy(() => import('./pages/ContactsPage').then((module) => ({ default: module.ContactsPage })));
const OrdersPage = lazy(() => import('./pages/OrdersPage').then((module) => ({ default: module.OrdersPage })));
const PipelineBoard = lazy(() => import('./pages/PipelinePage').then((module) => ({ default: module.PipelineBoard }))) as typeof PipelineBoardType;
const InternalActivity = lazy(() => import('./pages/PipelinePage').then((module) => ({ default: module.InternalActivity }))) as typeof InternalActivityType;

type Page = DashboardSection;

function changedConfigurationLabels(current: AgentConfiguration, proposed: AgentConfigurationInput) {
  const labels: Array<[boolean, string]> = [
    [current.model !== proposed.model, 'Modelo'],
    [current.instructions !== proposed.instructions, 'Instrucciones'],
    [current.operationalRules !== proposed.operationalRules, 'Reglas operativas'],
    [current.knowledge !== proposed.knowledge, 'Conocimiento'],
    [current.menuImageUrl !== proposed.menuImageUrl, 'Imagen'],
    [JSON.stringify(current.menuItems) !== JSON.stringify(proposed.menuItems), 'Productos'],
    [JSON.stringify(current.menuCategories) !== JSON.stringify(proposed.menuCategories), 'Categorías'],
    [JSON.stringify(current.tools) !== JSON.stringify(proposed.tools), 'Herramientas'],
    [JSON.stringify(current.customTools) !== JSON.stringify(proposed.customTools), 'Herramientas personalizadas'],
  ];
  return labels.filter(([changed]) => changed).map(([, label]) => label);
}

function configurationProposalChanges(current: AgentConfiguration, proposed: AgentConfigurationInput) {
  const changes: Array<{ label: string; before: string; after: string }> = [];
  if (current.model !== proposed.model) changes.push({ label: 'Modelo', before: current.model, after: proposed.model });
  if (current.instructions !== proposed.instructions) changes.push({ label: 'Instrucciones adicionales', before: current.instructions || '(vacías)', after: proposed.instructions || '(vacías)' });
  if (current.operationalRules !== proposed.operationalRules) changes.push({ label: 'Reglas operativas', before: current.operationalRules || '(vacías)', after: proposed.operationalRules || '(vacías)' });
  if (current.knowledge !== proposed.knowledge) changes.push({ label: 'Conocimiento del negocio', before: current.knowledge, after: proposed.knowledge });
  if (current.menuImageUrl !== proposed.menuImageUrl) changes.push({ label: 'Imagen del menú', before: current.menuImageUrl || '(sin imagen)', after: proposed.menuImageUrl || '(sin imagen)' });
  if (JSON.stringify(current.menuCategories) !== JSON.stringify(proposed.menuCategories)) changes.push({ label: 'Categorías', before: current.menuCategories.join(' · '), after: proposed.menuCategories.join(' · ') });
  const oldProducts = new Map(current.menuItems.map((product) => [product.code, product]));
  const newProducts = new Map(proposed.menuItems.map((product) => [product.code, product]));
  for (const product of proposed.menuItems) {
    const old = oldProducts.get(product.code);
    if (!old) changes.push({ label: `Producto agregado · ${product.name}`, before: 'No existía', after: `${product.category} · Q${product.price} · ${product.enabled ? 'Disponible' : 'Desactivado'}` });
    else if (JSON.stringify(old) !== JSON.stringify(product)) changes.push({ label: `Producto editado · ${product.name}`, before: `${old.category} · Q${old.price} · ${old.enabled ? 'Disponible' : 'Desactivado'}`, after: `${product.category} · Q${product.price} · ${product.enabled ? 'Disponible' : 'Desactivado'}` });
  }
  for (const product of current.menuItems) if (!newProducts.has(product.code)) changes.push({ label: `Producto eliminado · ${product.name}`, before: `${product.category} · Q${product.price}`, after: 'Se eliminará' });
  if (JSON.stringify(current.tools) !== JSON.stringify(proposed.tools)) changes.push({ label: 'Herramientas', before: JSON.stringify(current.tools), after: JSON.stringify(proposed.tools) });
  if (JSON.stringify(current.customTools) !== JSON.stringify(proposed.customTools)) changes.push({ label: 'Herramientas personalizadas', before: JSON.stringify(current.customTools, null, 2), after: JSON.stringify(proposed.customTools, null, 2) });
  return changes;
}

export function DashboardShell() {
  const [user, setUser] = useState<AdminUser | null>(null);
  const [ready, setReady] = useState(false);
  const route = useParams<{ section: string; conversationId?: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const pages: Page[] = ['dashboard', 'inbox', 'contacts', 'orders', 'pipeline', 'menu', 'agent', 'settings'];
  const page: Page = pages.includes(route.section as Page) ? route.section as Page : 'dashboard';
  function setPage(nextPage: Page) { navigate(`/${nextPage}`); }
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selectedId, setSelectedIdState] = useState<string | null>(route.conversationId ?? null);
  function setSelectedId(id: string | null) {
    setSelectedIdState(id);
    if (id) navigate(`/inbox/${encodeURIComponent(id)}`);
    else if (page === 'inbox' && route.conversationId) navigate('/inbox');
  }
  const [messages, setMessages] = useState<ConversationMessage[]>([]);
  const [conversationActivities, setConversationActivities] = useState<ConversationActivity[]>([]);
  const [pipelineCards, setPipelineCards] = useState<PipelineCard[]>([]);
  const [loadingPipeline, setLoadingPipeline] = useState(false);
  const [pipelineHasMore, setPipelineHasMore] = useState(false);
  const [lostTarget, setLostTarget] = useState<PipelineCard | null>(null);
  const [lostReason, setLostReason] = useState<PipelineLostReason>('NO_RESPONSE');
  const [messageCursor, setMessageCursor] = useState<string | null>(null);
  const [loadingOlderMessages, setLoadingOlderMessages] = useState(false);
  const [agentState, setAgentState] = useState<AgentState | null>(null);
  const [agentTraceOpen, setAgentTraceOpen] = useState(false);
  const [agentTraceEvents, setAgentTraceEvents] = useState<AgentTraceEvent[]>([]);
  const [agentTraceCursor, setAgentTraceCursor] = useState<string | null>(null);
  const [agentTraceLoading, setAgentTraceLoading] = useState(false);
  const [agentTraceError, setAgentTraceError] = useState('');
  const [agentTraceErrorsOnly, setAgentTraceErrorsOnly] = useState(false);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'unread' | 'agent' | 'team'>('all');
  const [draft, setDraft] = useState('');
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [contactEdit, setContactEdit] = useState<Conversation | null>(null);
  const [contactName, setContactName] = useState('');
  const [savingContact, setSavingContact] = useState(false);
  const [orderView, setOrderView] = useState<OrderView>('pending');
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [registeringOrder, setRegisteringOrder] = useState<string | null>(null);
  const [configuration, setConfiguration] = useState<AgentConfiguration | null>(null);
  const [configurationDraft, setConfigurationDraft] = useState<AgentConfiguration | null>(null);
  const [menuProductEditor, setMenuProductEditor] = useState<AgentMenuProduct | null>(null);
  const [customToolEditor, setCustomToolEditor] = useState<AgentCustomTool | null>(null);
  const [menuCategoryFilter, setMenuCategoryFilter] = useState('all');
  const [newMenuCategoryName, setNewMenuCategoryName] = useState('');
  const [openAiKey, setOpenAiKey] = useState('');
  const [openAiKeyConfigured, setOpenAiKeyConfigured] = useState(false);
  const [openAiKeySavedInDashboard, setOpenAiKeySavedInDashboard] = useState(false);
  const [savingOpenAiKey, setSavingOpenAiKey] = useState(false);
  const [agentTestMode, setAgentTestMode] = useState({ enabled: false, phoneNumber: '' });
  const [savingAgentTestMode, setSavingAgentTestMode] = useState(false);
  const [agentTestOpen, setAgentTestOpen] = useState(false);
  const [agentTestMessages, setAgentTestMessages] = useState<AdminAssistantMessage[]>([]);
  const [agentTestDraft, setAgentTestDraft] = useState('');
  const [agentTestBusy, setAgentTestBusy] = useState(false);
  const [agentTestError, setAgentTestError] = useState('');
  const [adminMessages, setAdminMessages] = useState<AdminAssistantMessage[]>([]);
  const [adminMessageDraft, setAdminMessageDraft] = useState('');
  const [adminAssistantBusy, setAdminAssistantBusy] = useState(false);
  const [adminProposal, setAdminProposal] = useState<AgentConfigurationInput | null>(null);
  const [adminConversationContextId, setAdminConversationContextId] = useState<string | null>(null);
  const [adminChatOpen, setAdminChatOpen] = useState(false);
  const [proposalReviewOpen, setProposalReviewOpen] = useState(false);
  const adminChatOwner = useRef<string | null>(null);
  const adminChatGeneration = useRef(0);
  const skipAdminChatPersist = useRef(false);
  const [history, setHistory] = useState<AgentConfigurationRevision[]>([]);
  const [loadingConfiguration, setLoadingConfiguration] = useState(false);
  const [savingConfiguration, setSavingConfiguration] = useState(false);
  const [restoringVersion, setRestoringVersion] = useState<number | null>(null);
  const [mobileChatOpen, setMobileChatOpen] = useState(false);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);
  const lastReadWamid = useRef(new Map<string, string>());
  const historyRef = useRef<HTMLDivElement>(null);
  const agentTestMessagesRef = useRef<HTMLDivElement>(null);
  const skipAgentTestPersist = useRef(false);
  const stickToBottomRef = useRef(true);
  const preserveScrollRef = useRef<{ height: number; top: number } | null>(null);

  useEffect(() => {
    if (!pages.includes(route.section as Page)) {
      navigate('/dashboard', { replace: true });
      return;
    }
    const routedConversationId = page === 'inbox' ? route.conversationId ?? null : null;
    setSelectedIdState(routedConversationId);
    setMobileChatOpen(Boolean(routedConversationId));
  }, [location.pathname]);

  useEffect(() => {
    if (!imagePreviewUrl) return;
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setImagePreviewUrl(null); };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [imagePreviewUrl]);

  useEffect(() => {
    if (agentTestOpen && agentTestMessagesRef.current) {
      agentTestMessagesRef.current.scrollTop = agentTestMessagesRef.current.scrollHeight;
    }
  }, [agentTestMessages, agentTestBusy, agentTestOpen]);

  useEffect(() => {
    if (!user) return;
    let restored: AdminAssistantMessage[] = [];
    try {
      const saved = window.sessionStorage.getItem(agentTestStorageKey(user.id));
      const value: unknown = saved ? JSON.parse(saved) : [];
      if (Array.isArray(value)) restored = value.filter((item): item is AdminAssistantMessage =>
        typeof item === 'object' && item !== null &&
        ((item as AdminAssistantMessage).role === 'user' || (item as AdminAssistantMessage).role === 'assistant') &&
        typeof (item as AdminAssistantMessage).content === 'string' && (item as AdminAssistantMessage).content.length <= 3000,
      ).slice(-20);
    } catch { /* Ignore an invalid local test transcript. */ }
    skipAgentTestPersist.current = true;
    setAgentTestMessages(restored);
  }, [user?.id]);

  useEffect(() => {
    if (!user) return;
    if (skipAgentTestPersist.current) {
      skipAgentTestPersist.current = false;
      return;
    }
    window.sessionStorage.setItem(agentTestStorageKey(user.id), JSON.stringify(agentTestMessages));
  }, [agentTestMessages, user?.id]);

  const selected = conversations.find((conversation) => conversation.id === selectedId) ?? null;
  const unreadCount = conversations.filter((conversation) => conversation.unread).length;
  const configurationDirty = Boolean(configuration && configurationDraft && (
    configuration.version !== configurationDraft.version ||
    configuration.model !== configurationDraft.model ||
    configuration.instructions !== configurationDraft.instructions ||
    configuration.operationalRules !== configurationDraft.operationalRules ||
    configuration.knowledge !== configurationDraft.knowledge ||
    configuration.menuImageUrl !== configurationDraft.menuImageUrl ||
    JSON.stringify(configuration.menuItems) !== JSON.stringify(configurationDraft.menuItems) ||
    JSON.stringify(configuration.menuCategories) !== JSON.stringify(configurationDraft.menuCategories) ||
    JSON.stringify(configuration.tools) !== JSON.stringify(configurationDraft.tools)
    || JSON.stringify(configuration.customTools) !== JSON.stringify(configurationDraft.customTools)
  ));
  const filteredConversations = useMemo(() => conversations.filter((conversation) => {
    const query = search.trim().toLocaleLowerCase();
    const matchesQuery = !query || `${conversation.displayName} ${conversation.peerPhone ?? ''} ${conversation.peerUserId ?? ''} ${messageText(conversation.latestMessage)}`.toLocaleLowerCase().includes(query);
    const matchesFilter = filter === 'all' || (filter === 'unread' ? conversation.unread : filter === 'agent' ? conversation.agentStatus?.status === 'enabled' : conversation.agentStatus?.status !== 'enabled');
    return matchesQuery && matchesFilter;
  }), [conversations, filter, search]);

  const refreshConversations = useCallback(async () => {
    setConversations((await api.conversations()).items);
  }, []);

  const refreshPipeline = useCallback(async () => {
    setLoadingPipeline(true);
    try { const result = await api.pipeline(); setPipelineCards(result.items); setPipelineHasMore(result.hasMore); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'No se pudo cargar el pipeline'); }
    finally { setLoadingPipeline(false); }
  }, []);

  const refreshMessages = useCallback(async (id: string, spinner = false) => {
    if (spinner) setLoadingMessages(true);
    try {
      const [pageResult, state, activities] = await Promise.all([api.messages(id), api.agent(id).catch(() => null), api.activities(id).catch(() => ({ items: [], nextCursor: null }))]);
      const orderedMessages = pageResult.items.slice().reverse();
      const history = historyRef.current;
      if (spinner) stickToBottomRef.current = true;
      else if (history) stickToBottomRef.current = history.scrollHeight - history.scrollTop - history.clientHeight < 100;
      setMessages((current) => {
        const latestIds = new Set(orderedMessages.map((message) => message.wamid));
        return [...current.filter((message) => !latestIds.has(message.wamid)), ...orderedMessages];
      });
      setMessageCursor(pageResult.nextCursor);
      setAgentState(state);
      setConversationActivities(activities.items.slice().reverse());
      const lastIncoming = pageResult.items.find((message) => message.origin === 'CUSTOMER');
      if (lastIncoming && lastReadWamid.current.get(id) !== lastIncoming.wamid) {
        void api.markRead(id, lastIncoming.wamid).then(() => {
          lastReadWamid.current.set(id, lastIncoming.wamid);
          return refreshConversations();
        }).catch(() => undefined);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'No se pudo cargar la conversación');
    } finally { if (spinner) setLoadingMessages(false); }
  }, [refreshConversations]);

  const movePipeline = useCallback(async (id: string, stage: PipelineStage, reason: PipelineLostReason | null = null) => {
    try {
      await api.movePipeline(id, stage, reason);
      await Promise.all([refreshPipeline(), refreshConversations()]);
      if (selectedId === id) await refreshMessages(id);
      setNotice(`Conversación movida a ${pipelineStages.find((item) => item.id === stage)?.label ?? stage}`);
    } catch (error) { setError(error instanceof Error ? error.message : 'No se pudo mover la conversación'); }
  }, [refreshPipeline, refreshConversations, refreshMessages, selectedId]);

  const deletePipelineOpportunity = useCallback(async (item: PipelineCard) => {
    if (!window.confirm(`¿Quitar a ${item.displayName} del pipeline? La conversación y sus mensajes se conservarán.`)) return;
    try {
      await api.deletePipeline(item.id);
      await Promise.all([refreshPipeline(), refreshConversations()]);
      setNotice('Oportunidad quitada del pipeline');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'No se pudo quitar del pipeline'); }
  }, [refreshPipeline, refreshConversations]);

  const loadOlderMessages = useCallback(async () => {
    if (!selectedId || !messageCursor || loadingOlderMessages) return;
    const history = historyRef.current;
    if (history) preserveScrollRef.current = { height: history.scrollHeight, top: history.scrollTop };
    setLoadingOlderMessages(true);
    try {
      const pageResult = await api.messages(selectedId, messageCursor);
      setMessages((current) => {
        const existing = new Set(current.map((message) => message.wamid));
        const older = pageResult.items.slice().reverse().filter((message) => !existing.has(message.wamid));
        return [...older, ...current];
      });
      setMessageCursor(pageResult.nextCursor);
      stickToBottomRef.current = false;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'No se pudo cargar el historial anterior');
      preserveScrollRef.current = null;
    } finally { setLoadingOlderMessages(false); }
  }, [selectedId, messageCursor, loadingOlderMessages]);

  const refreshAgentTrace = useCallback(async (id: string, initial = false) => {
    if (initial) setAgentTraceLoading(true);
    try {
      const pageResult = await api.agentTrace(id);
      if (selectedId !== id) return;
      setAgentTraceEvents(pageResult.items);
      setAgentTraceCursor(pageResult.nextCursor);
      setAgentTraceError('');
    } catch (reason) {
      if (selectedId === id) setAgentTraceError(reason instanceof Error ? reason.message : 'No se pudo cargar la actividad del agente');
    } finally {
      if (initial && selectedId === id) setAgentTraceLoading(false);
    }
  }, [selectedId]);

  const loadOlderAgentTrace = useCallback(async () => {
    if (!selectedId || !agentTraceCursor || agentTraceLoading) return;
    setAgentTraceLoading(true);
    try {
      const pageResult = await api.agentTrace(selectedId, agentTraceCursor);
      setAgentTraceEvents((current) => [...pageResult.items, ...current]);
      setAgentTraceCursor(pageResult.nextCursor);
    } catch (reason) {
      setAgentTraceError(reason instanceof Error ? reason.message : 'No se pudo cargar actividad anterior');
    } finally { setAgentTraceLoading(false); }
  }, [selectedId, agentTraceCursor, agentTraceLoading]);

  useEffect(() => {
    if (!agentTraceOpen || !selectedId) return;
    setAgentTraceEvents([]);
    setAgentTraceCursor(null);
    setAgentTraceError('');
    void refreshAgentTrace(selectedId, true);
    const interval = window.setInterval(() => { void refreshAgentTrace(selectedId); }, 5000);
    return () => window.clearInterval(interval);
  }, [agentTraceOpen, selectedId, refreshAgentTrace]);

  useEffect(() => {
    void (async () => {
      try {
        if (readSession()) setUser(await api.me());
      } catch { clearSession(); }
      setReady(true);
    })();
  }, []);

  useEffect(() => {
    if (!user) return;
    let mounted = true;
    const refresh = async () => {
      try { await refreshConversations(); }
      catch (reason) { if (mounted) setError(reason instanceof Error ? reason.message : 'No se pudo actualizar la bandeja'); }
    };
    void refresh();
    const interval = window.setInterval(() => { void refresh(); }, 7000);
    return () => { mounted = false; window.clearInterval(interval); };
  }, [user, refreshConversations]);

  useEffect(() => {
    if (page !== 'inbox' || !selectedId || !user) return;
    void refreshMessages(selectedId, true);
    const interval = window.setInterval(() => { void refreshMessages(selectedId); }, 5000);
    return () => window.clearInterval(interval);
  }, [page, selectedId, user, refreshMessages]);

  useLayoutEffect(() => {
    const history = historyRef.current;
    if (!history) return;
    const previous = preserveScrollRef.current;
    if (previous) {
      history.scrollTop = previous.top + history.scrollHeight - previous.height;
      preserveScrollRef.current = null;
    } else if (stickToBottomRef.current) {
      history.scrollTop = history.scrollHeight;
      stickToBottomRef.current = false;
    }
  }, [messages, conversationActivities, selectedId]);

  useEffect(() => {
    if (!notice && !error) return;
    const timeout = window.setTimeout(() => { setNotice(''); setError(''); }, 3200);
    return () => window.clearTimeout(timeout);
  }, [notice, error]);

  const loadOrders = useCallback(async (view: OrderView) => {
    setLoadingOrders(true);
    try { setOrders((await api.orders(view)).items); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'No se pudieron cargar los pedidos'); }
    finally { setLoadingOrders(false); }
  }, []);

  useEffect(() => { if (page === 'orders' && user) void loadOrders(orderView); }, [page, orderView, user, loadOrders]);
  useEffect(() => { if (page === 'pipeline' && user) void refreshPipeline(); }, [page, user, refreshPipeline]);

  const loadConfiguration = useCallback(async () => {
    setLoadingConfiguration(true);
    try {
      const result = await api.agentConfiguration();
      setConfiguration(result.current);
      setConfigurationDraft(result.current);
      setHistory(result.history);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'No se pudo cargar la configuración'); }
    finally { setLoadingConfiguration(false); }
  }, []);

  useEffect(() => { if ((page === 'agent' || page === 'menu' || page === 'settings') && user) void loadConfiguration(); }, [page, user, loadConfiguration]);
  useEffect(() => {
    if (!user) { adminChatOwner.current = null; return; }
    const storageKey = `crm-admin-assistant:${user.id}`;
    skipAdminChatPersist.current = true;
    try {
      const saved = JSON.parse(window.localStorage.getItem(storageKey) ?? '{}') as { messages?: unknown; proposal?: unknown; conversationId?: unknown };
      setAdminMessages(Array.isArray(saved.messages) ? saved.messages.filter((message): message is AdminAssistantMessage =>
        typeof message === 'object' && message !== null &&
        ((message as AdminAssistantMessage).role === 'user' || (message as AdminAssistantMessage).role === 'assistant') &&
        typeof (message as AdminAssistantMessage).content === 'string') : []);
      setAdminProposal(saved.proposal && typeof saved.proposal === 'object' ? saved.proposal as AgentConfigurationInput : null);
      setAdminConversationContextId(typeof saved.conversationId === 'string' ? saved.conversationId : null);
    } catch {
      setAdminMessages([]);
      setAdminProposal(null);
      setAdminConversationContextId(null);
    }
    adminChatOwner.current = user.id;
  }, [user]);
  useEffect(() => {
    if (!user || page !== 'settings') return;
    void api.agentTestMode().then(setAgentTestMode)
      .catch((reason) => setError(reason instanceof Error ? reason.message : 'No se pudo cargar el modo de prueba'));
  }, [page, user]);
  useEffect(() => {
    if (!user || adminChatOwner.current !== user.id) return;
    if (skipAdminChatPersist.current) { skipAdminChatPersist.current = false; return; }
    try {
      window.localStorage.setItem(`crm-admin-assistant:${user.id}`, JSON.stringify({ messages: adminMessages, proposal: adminProposal, conversationId: adminConversationContextId }));
    } catch { /* The chat remains available if browser storage is full or disabled. */ }
  }, [adminMessages, adminProposal, adminConversationContextId, user]);
  useEffect(() => {
    if (!user) return;
    void api.openAiKeyStatus().then((status) => {
      setOpenAiKeyConfigured(status.configured);
      setOpenAiKeySavedInDashboard(status.savedInDashboard);
    }).catch((reason) => setError(reason instanceof Error ? reason.message : 'No se pudo consultar la API key'));
  }, [user]);

  function openConversation(conversation: Conversation) {
    setPage('inbox');
    setSelectedId(conversation.id);
    setMobileChatOpen(true);
    setMessages([]);
    setMessageCursor(null);
    setImagePreviewUrl(null);
    stickToBottomRef.current = true;
    preserveScrollRef.current = null;
    setError('');
  }

  async function sendMessage(event: FormEvent) {
    event.preventDefault();
    const text = draft.trim();
    if (!selectedId || !text || sending) return;
    setSending(true);
    try {
      await api.send(selectedId, text);
      setDraft('');
      await Promise.all([refreshMessages(selectedId), refreshConversations()]);
      setNotice('Mensaje enviado · el equipo tomó el control de este chat');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'No se pudo enviar el mensaje'); }
    finally { setSending(false); }
  }

  async function toggleAgent() {
    if (!selectedId) return;
    if (agentState?.status === 'disabled') { setError('Quita primero el bloqueo permanente desde Contactos.'); return; }
    try {
      const state = agentState?.status === 'paused' ? await api.resumeAgent(selectedId) : await api.pauseAgent(selectedId);
      setAgentState(state);
      await refreshConversations();
      setNotice(state.status === 'paused' ? 'Agente pausado en esta conversación' : 'Agente reactivado en esta conversación');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'No se pudo cambiar el agente'); }
  }

  async function toggleContactAgent(conversation: Conversation) {
    const disabled = conversation.agentStatus?.status !== 'disabled';
    try {
      const state = await api.setContactAgentDisabled(conversation.id, disabled);
      setConversations((current) => current.map((item) => item.id === conversation.id ? { ...item, agentStatus: state } : item));
      if (selectedId === conversation.id) setAgentState(state);
      setNotice(disabled ? 'Agente desactivado permanentemente para este contacto' : 'Agente habilitado para este contacto');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'No se pudo actualizar el agente del contacto'); }
  }

  async function resetContext() {
    if (!selectedId) return;
    try { setAgentState(await api.resetContext(selectedId)); setNotice('Contexto del agente reiniciado'); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'No se pudo reiniciar el contexto'); }
  }

  function beginContactEdit(conversation: Conversation) {
    setContactEdit(conversation);
    setContactName(conversation.customName ?? '');
  }

  async function saveContact(event: FormEvent) {
    event.preventDefault();
    if (!contactEdit || savingContact) return;
    setSavingContact(true);
    try {
      const result = await api.setContactName(contactEdit.id, contactName.trim() || null);
      setConversations((current) => current.map((conversation) => conversation.id === contactEdit.id ? { ...conversation, ...result } : conversation));
      setContactEdit(null);
      setNotice(result.customName ? 'Nombre de contacto actualizado' : 'Se restauró el nombre de WhatsApp');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'No se pudo guardar el contacto'); }
    finally { setSavingContact(false); }
  }

  async function registerOrder(order: CustomerOrder) {
    setRegisteringOrder(order.id);
    try {
      await api.registerOrder(order.id);
      setNotice('Pedido movido a Registrados');
      await Promise.all([loadOrders(orderView), refreshPipeline()]);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'No se pudo actualizar el pedido'); }
    finally { setRegisteringOrder(null); }
  }

  async function publishConfiguration(event?: FormEvent) {
    event?.preventDefault();
    if (!configuration || !configurationDraft || savingConfiguration) return;
    setSavingConfiguration(true);
    try {
      const result = await api.publishAgentConfiguration(configuration.version, {
        model: configurationDraft.model.trim(),
        instructions: configurationDraft.instructions,
        operationalRules: configurationDraft.operationalRules,
        knowledge: configurationDraft.knowledge,
        menuImageUrl: configurationDraft.menuImageUrl?.trim() || null,
        menuItems: configurationDraft.menuItems,
        menuCategories: configurationDraft.menuCategories,
        tools: configurationDraft.tools,
        customTools: configurationDraft.customTools,
      });
      setConfiguration(result.current);
      setConfigurationDraft(result.current);
      setHistory(result.history);
      setNotice(`Configuración publicada · versión ${result.current.version}`);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'No se pudo publicar la configuración'); }
    finally { setSavingConfiguration(false); }
  }

  async function sendAgentTestMessage(event: FormEvent) {
    event.preventDefault();
    if (!configurationDraft || agentTestBusy || !agentTestDraft.trim()) return;
    const messages = [...agentTestMessages, { role: 'user' as const, content: agentTestDraft.trim() }].slice(-20);
    setAgentTestMessages(messages);
    setAgentTestDraft('');
    setAgentTestError('');
    setAgentTestBusy(true);
    try {
      const result = await api.agentTestChat({
        model: configurationDraft.model.trim(), instructions: configurationDraft.instructions,
        operationalRules: configurationDraft.operationalRules, knowledge: configurationDraft.knowledge,
        menuImageUrl: configurationDraft.menuImageUrl, menuItems: configurationDraft.menuItems,
        menuCategories: configurationDraft.menuCategories, tools: configurationDraft.tools,
        customTools: configurationDraft.customTools,
      }, messages);
      setAgentTestMessages((current) => [...current, { role: 'assistant' as const, content: result.reply }].slice(-20));
    } catch (reason) {
      setAgentTestError(reason instanceof Error ? reason.message : 'No se pudo probar el agente.');
    } finally { setAgentTestBusy(false); }
  }

  async function saveOpenAiKey(event: FormEvent) {
    event.preventDefault();
    if (!openAiKey.trim() || savingOpenAiKey) return;
    setSavingOpenAiKey(true);
    try {
      const status = await api.saveOpenAiKey(openAiKey.trim());
      setOpenAiKey('');
      setOpenAiKeyConfigured(status.configured);
      setOpenAiKeySavedInDashboard(status.savedInDashboard);
      setNotice('API key guardada de forma cifrada. El worker la usará sin reiniciarse.');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'No se pudo guardar la API key'); }
    finally { setSavingOpenAiKey(false); }
  }

  async function clearOpenAiKey() {
    if (!openAiKeySavedInDashboard) return;
    setSavingOpenAiKey(true);
    try {
      const status = await api.clearOpenAiKey();
      setOpenAiKeyConfigured(status.configured);
      setOpenAiKeySavedInDashboard(status.savedInDashboard);
      setNotice(status.configured ? 'Se quitó la clave guardada; sigue activa la clave del servidor.' : 'Se quitó la API key.');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'No se pudo quitar la API key'); }
    finally { setSavingOpenAiKey(false); }
  }

  async function saveAgentTestMode(event: FormEvent) {
    event.preventDefault();
    if (savingAgentTestMode) return;
    setSavingAgentTestMode(true);
    try {
      const saved = await api.saveAgentTestMode(agentTestMode);
      setAgentTestMode(saved);
      setNotice(saved.enabled ? 'Modo de prueba activado para el número configurado.' : 'Modo de prueba desactivado. El agente puede atender todos los números.');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'No se pudo guardar el modo de prueba'); }
    finally { setSavingAgentTestMode(false); }
  }

  async function sendAdminAssistantMessage(event: FormEvent) {
    event.preventDefault();
    const content = adminMessageDraft.trim();
    if (!content || adminAssistantBusy) return;
    const nextMessages = [...adminMessages, { role: 'user' as const, content }];
    const generation = adminChatGeneration.current;
    setAdminMessages(nextMessages);
    setAdminMessageDraft('');
    setAdminAssistantBusy(true);
    setAdminProposal(null);
    try {
      const result = await api.agentAssistant(nextMessages, adminConversationContextId);
      if (generation !== adminChatGeneration.current) return;
      const compactedMessages = result.summary
        ? [
            { role: 'assistant' as const, content: `Resumen del contexto anterior:\n\n${result.summary}` },
            ...nextMessages.slice(-12),
          ]
        : nextMessages;
      setAdminMessages([...compactedMessages, { role: 'assistant', content: result.reply }]);
      setAdminProposal(result.configuration);
    } catch (reason) {
      if (generation !== adminChatGeneration.current) return;
      setAdminMessages(nextMessages);
      setError(reason instanceof Error ? reason.message : 'No se pudo consultar al asistente');
    } finally { setAdminAssistantBusy(false); }
  }

  async function applyAdminProposal() {
    if (!configuration || !adminProposal || savingConfiguration) return;
    setSavingConfiguration(true);
    try {
      const result = await api.publishAgentConfiguration(configuration.version, adminProposal);
      setConfiguration(result.current);
      setConfigurationDraft(result.current);
      setHistory(result.history);
      setAdminProposal(null);
      setProposalReviewOpen(false);
      setNotice(`Cambios aplicados · configuración v${result.current.version}`);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'No se pudieron aplicar los cambios'); }
    finally { setSavingConfiguration(false); }
  }

  function startNewAdminChat() {
    adminChatGeneration.current += 1;
    setAdminMessages([]);
    setAdminMessageDraft('');
    setAdminProposal(null);
    setAdminConversationContextId(null);
    setProposalReviewOpen(false);
    if (user) window.localStorage.removeItem(`crm-admin-assistant:${user.id}`);
  }

  async function restoreConfiguration(revision: AgentConfigurationRevision) {
    if (!configuration || restoringVersion !== null) return;
    setRestoringVersion(revision.version);
    try {
      const result = await api.restoreAgentConfiguration(revision.version, configuration.version);
      setConfiguration(result.current);
      setConfigurationDraft(result.current);
      setHistory(result.history);
      setNotice(`Se restauró la versión ${revision.version} como versión ${result.current.version}`);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'No se pudo restaurar la versión'); }
    finally { setRestoringVersion(null); }
  }

  function saveMenuProduct(productDraft: AgentMenuProduct, originalCode: string) {
    if (!configurationDraft || !productDraft.name.trim() || !productDraft.category || !Number.isSafeInteger(productDraft.price) || productDraft.price < 0 || productDraft.price > 1_000_000) {
      setError('Revisa el nombre, categoría y precio del producto.');
      return;
    }
    let code = productDraft.code.trim();
    if (!code && !originalCode) {
      const base = productDraft.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 48) || 'producto';
      code = `custom_${base}`;
      let suffix = 2;
      while (configurationDraft.menuItems.some((product) => product.code === code)) code = `custom_${base}_${suffix++}`;
    }
    if (!/^[a-z0-9_]{2,64}$/.test(code)) {
      setError('El código debe tener entre 2 y 64 caracteres: minúsculas, números y guion bajo.');
      return;
    }
    if (configurationDraft.menuItems.some((product) => product.code === code && product.code !== originalCode)) {
      setError('Ya existe otro producto con ese código.');
      return;
    }
    const product = { ...productDraft, code, name: productDraft.name.trim() };
    if (originalCode && !configurationDraft.menuItems.some((item) => item.code === originalCode)) {
      setError('El producto cambió en otra sesión. Recarga el catálogo antes de guardar.');
      return;
    }
    if (!originalCode && configurationDraft.menuItems.length >= 200) {
      setError('El menú alcanzó el límite de 200 productos.');
      return;
    }
    setConfigurationDraft({ ...configurationDraft, menuItems: originalCode
      ? configurationDraft.menuItems.map((item) => item.code === originalCode ? product : item)
      : [...configurationDraft.menuItems, product] });
    setMenuProductEditor(null);
    setNotice('Producto actualizado. Publica los cambios para aplicarlos.');
  }

  function removeMenuProduct(code: string) {
    if (!configurationDraft) return;
    const menuItems = configurationDraft.menuItems.filter((item) => item.code !== code);
    if (menuItems.length === 0) {
      setError('Debe quedar al menos un producto en el catálogo. Puedes desactivarlo en lugar de eliminarlo.');
      return;
    }
    setConfigurationDraft({ ...configurationDraft, menuItems });
    setMenuProductEditor(null);
    setNotice('Producto eliminado del borrador. Publica los cambios para aplicarlos.');
  }

  function addMenuCategory(event: FormEvent) {
    event.preventDefault();
    if (!configurationDraft || !newMenuCategoryName.trim()) return;
    const name = newMenuCategoryName.trim();
    if (configurationDraft.menuCategories.some((category) => category.toLocaleLowerCase() === name.toLocaleLowerCase())) {
      setError('Ya existe una categoría con ese nombre.');
      return;
    }
    if (configurationDraft.menuCategories.length >= 50) {
      setError('El máximo es de 50 categorías.');
      return;
    }
    setConfigurationDraft({ ...configurationDraft, menuCategories: [...configurationDraft.menuCategories, name] });
    setNewMenuCategoryName('');
    setNotice('Categoría agregada. Publica los cambios para aplicarla.');
  }

  function renameMenuCategory(currentName: string, nextName: string) {
    if (!configurationDraft || !nextName.trim()) return false;
    const name = nextName.trim();
    if (configurationDraft.menuCategories.some((category) => category !== currentName && category.toLocaleLowerCase() === name.toLocaleLowerCase())) {
      setError('Ya existe una categoría con ese nombre.');
      return false;
    }
    setConfigurationDraft({
      ...configurationDraft,
      menuCategories: configurationDraft.menuCategories.map((category) => category === currentName ? name : category),
      menuItems: configurationDraft.menuItems.map((product) => product.category === currentName ? { ...product, category: name } : product),
    });
    if (menuCategoryFilter === currentName) setMenuCategoryFilter(name);
    return true;
  }

  function deleteMenuCategory(category: string) {
    if (!configurationDraft) return;
    if (configurationDraft.menuItems.some((product) => product.category === category)) {
      setError('Primero asigna los productos de esta categoría a otra categoría.');
      return;
    }
    if (configurationDraft.menuCategories.length <= 1) {
      setError('Debe quedar al menos una categoría.');
      return;
    }
    setConfigurationDraft({ ...configurationDraft, menuCategories: configurationDraft.menuCategories.filter((item) => item !== category) });
    if (menuCategoryFilter === category) setMenuCategoryFilter('all');
  }

  function createNewMenuProduct() {
    if (!configurationDraft) return;
    setMenuProductEditor({
      code: '', category: configurationDraft.menuCategories[0] ?? '', name: '', price: 0,
      kind: 'regular', enabled: true, chocolateBreadAllowed: false, mediaUrls: [], metaProductRetailerId: null,
    });
  }

  function createNewCustomTool() {
    if (!configurationDraft || configurationDraft.customTools.length >= 25) return;
    setCustomToolEditor({ id: '', name: '', description: '', enabled: true, parameters: [], action: { type: 'send_message', textTemplate: '' } });
  }

  function saveCustomTool(toolDraft: AgentCustomTool) {
    if (!configurationDraft || !toolDraft.name.trim() || toolDraft.description.trim().length < 8) {
      setError('Completa el nombre y una descripción clara para la IA.');
      return;
    }
    const id = toolDraft.id || `tool_${crypto.randomUUID().replaceAll('-', '').slice(0, 24)}`;
    const tool = { ...toolDraft, id, name: toolDraft.name.trim(), description: toolDraft.description.trim() };
    const duplicate = configurationDraft.customTools.some((item) => item.name === tool.name && item.id !== id);
    if (duplicate) { setError('Ya existe una herramienta con ese nombre.'); return; }
    const customTools = configurationDraft.customTools.some((item) => item.id === id)
      ? configurationDraft.customTools.map((item) => item.id === id ? tool : item)
      : [...configurationDraft.customTools, tool];
    setConfigurationDraft({ ...configurationDraft, customTools });
    setCustomToolEditor(null);
    setNotice('Herramienta guardada en el borrador. Publícala para que el agente pueda usarla.');
  }

  function removeCustomTool(id: string) {
    if (!configurationDraft) return;
    setConfigurationDraft({ ...configurationDraft, customTools: configurationDraft.customTools.filter((tool) => tool.id !== id) });
    setCustomToolEditor(null);
    setNotice('Herramienta eliminada del borrador. Publica los cambios para aplicarlos.');
  }

  async function logout() {
    try { await api.logout(); } catch { /* The session can already have expired. */ }
    clearSession();
    setUser(null);
    setSelectedId(null);
    setConversations([]);
  }

  if (!ready) return <div className="loading-screen"><div className="brand-symbol">dt<span /></div><span>Cargando CRM…</span></div>;
  if (!user) return <LoginPage onLogin={(next) => { setUser(next); navigate('/dashboard', { replace: true }); }} />;



  return <main className={`dashboard ${page === 'inbox' && mobileChatOpen ? 'mobile-chat-open' : ''}`}>
    <DashboardNavigation page={page} userEmail={user.email} unreadCount={unreadCount} contactCount={conversations.length} onNavigate={(target) => { setPage(target); setMobileChatOpen(false); if (target === 'contacts') setFilter('all'); }} onLogout={() => void logout()} />

    {page === 'dashboard' && <Suspense fallback={<div className="page-loading">Cargando inicio…</div>}><DashboardPage /></Suspense>}

    {page === 'inbox' && <>
      <section className="conversation-column">
        <header className="page-heading"><div><span className="eyebrow">ATENCIÓN AL CLIENTE</span><h1>Bandeja</h1></div><button className="icon-button" title="Actualizar" onClick={() => void refreshConversations()}><RotateCcw size={16} /></button></header>
        <label className="search-input"><Search size={16} /><input placeholder="Buscar chats o mensajes" value={search} onChange={(event) => setSearch(event.target.value)} /><kbd>⌘ K</kbd></label>
        <div className="conversation-filters">
          {([['all', 'Todos'], ['unread', 'Nuevos'], ['agent', 'Agente'], ['team', 'Equipo']] as const).map(([key, label]) => <button key={key} className={filter === key ? 'selected' : ''} onClick={() => setFilter(key)}>{label}{key === 'unread' && unreadCount > 0 ? <b>{unreadCount}</b> : null}</button>)}
        </div>
        <div className="column-label"><span>CONVERSACIONES RECIENTES</span><span>{filteredConversations.length}</span></div>
        <div className="conversation-rows">
          {filteredConversations.length === 0 ? <EmptyState icon={MessageCircle} title={search ? 'Sin resultados' : 'Todo está al día'} detail={search ? 'Prueba buscar por otro nombre o teléfono.' : 'Las conversaciones nuevas aparecerán aquí.'} /> : filteredConversations.map((conversation, index) => <button key={conversation.id} className={`conversation-card ${selectedId === conversation.id ? 'current' : ''}`} onClick={() => openConversation(conversation)}>
            <div className={`person-avatar tone-${index % 5}`}>{initials(conversation.displayName)}{conversation.unread && <i />}</div>
            <div className="conversation-card-content"><div className="conversation-card-top"><strong>{conversation.displayName}</strong><time>{timeLabel(conversation.latestMessage.sentAt ?? conversation.latestMessage.receivedAt)}</time></div><div className="conversation-preview"><span>{messageText(conversation.latestMessage)}</span>{conversation.unread && <b />}</div><div className="conversation-card-meta"><span className={conversation.agentStatus?.status !== 'enabled' ? 'team-tag' : 'agent-tag'}>{conversation.agentStatus?.status === 'disabled' ? 'IA DESACTIVADA' : conversation.agentStatus?.status === 'paused' ? 'EQUIPO' : 'AGENTE'}</span><span>{conversation.peerPhone || conversation.peerUserId}</span></div></div>
          </button>)}
        </div>
      </section>

      <section className="chat-workspace">
        {!selected ? <div className="chat-welcome"><div className="welcome-symbol"><MessageCircle size={32} /><span><Sparkles size={16} /></span></div><span className="eyebrow">CRM · DULCE TENTACIÓN</span><h2>Conversaciones<br /><em>conectadas.</em></h2><p>Selecciona un chat para ver el historial, responder y administrar al agente.</p><div className="welcome-metrics"><div><b>{conversations.length}</b><span>conversaciones</span></div><i /><div><b>{unreadCount}</b><span>por atender</span></div></div></div> : <>
          <header className="chat-header"><button className="mobile-back icon-button" onClick={() => setMobileChatOpen(false)} aria-label="Volver a la bandeja"><ArrowLeft size={19} /></button><div className="person-avatar tone-1 large-avatar">{initials(selected.displayName)}</div><div className="chat-heading-copy"><strong>{selected.displayName}</strong><span><Phone size={12} />{selected.peerPhone || selected.peerUserId || 'WhatsApp'}</span></div><span className="pipeline-stage-badge">{pipelineStages.find((item) => item.id === selected.pipelineStage)?.label ?? 'Nuevo'}</span><span className="chat-channel"><span /> WhatsApp conectado</span><button className="icon-button agent-trace-trigger" onClick={() => setAgentTraceOpen(true)} aria-label="Ver actividad del agente" title="Actividad del agente"><Activity size={18} /></button><button className="icon-button"><MoreHorizontal size={19} /></button></header>
          {agentState?.status !== 'enabled' && <div className="takeover-notice"><div><UserRound size={15} /><span><b>{agentState?.status === 'disabled' ? 'Agente bloqueado para este contacto' : 'El equipo tiene el control'}</b><small>{agentState?.status === 'disabled' ? 'Solo se habilita desde Contactos.' : 'El agente está pausado para esta conversación.'}</small></span></div>{agentState?.status === 'paused' && <button onClick={() => void toggleAgent()}>Reactivar</button>}</div>}
          <div className="message-history" ref={historyRef} onScroll={(event) => { if (event.currentTarget.scrollTop < 100) void loadOlderMessages(); }}><div className="history-date">MENSAJES RECIENTES</div>{loadingOlderMessages && <div className="history-loading">Cargando mensajes anteriores…</div>}{loadingMessages ? <div className="history-loading">Cargando historial…</div> : messages.length === 0 && conversationActivities.length === 0 ? <EmptyState icon={MessageCircle} title="Aún no hay mensajes" detail="Los mensajes aparecerán aquí cuando estén disponibles." /> : [...messages.map((message) => ({ kind: 'message' as const, at: message.sentAt ?? message.receivedAt, key: message.wamid, message })), ...conversationActivities.map((activity) => ({ kind: 'activity' as const, at: activity.createdAt, key: `activity-${activity.id}`, activity }))].sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).map((entry) => {
            if (entry.kind === 'activity') return <InternalActivity key={entry.key} activity={entry.activity} />;
            const message = entry.message;
            const outgoing = message.origin !== 'CUSTOMER';
            return <div key={message.wamid} className={`message-row ${outgoing ? 'outgoing' : 'incoming'}`}><div className="message-bubble">{!outgoing && <span className="message-author">{selected.displayName}</span>}{['image', 'audio'].includes(message.type) ? <ConversationMedia conversationId={selected.id} message={message} onOpenImage={setImagePreviewUrl} onImageLoad={() => { if (message.wamid === messages.at(-1)?.wamid && historyRef.current) historyRef.current.scrollTop = historyRef.current.scrollHeight; }} /> : <p>{messageText(message)}</p>}{typeof message.payload.caption === 'string' && <small className="media-caption">{message.payload.caption}</small>}<footer><time>{timeLabel(message.sentAt ?? message.receivedAt)}</time>{outgoing && <CheckCheck size={13} />}</footer></div></div>;
          })}{agentState?.status === 'enabled' && agentState.isResponding && <div className="message-row incoming" role="status" aria-live="polite"><div className="agent-typing-indicator"><span>El agente está respondiendo</span><i><b /><b /><b /></i></div></div>}<div aria-hidden="true" /></div>
          <div className="reply-area"><div className="reply-context"><span><ShieldCheck size={13} /> Respondes como administrador</span><span>Enviar toma el control del agente</span></div><form className="reply-box" onSubmit={(event) => void sendMessage(event)}><button type="button" aria-label="Adjuntar archivo" title="Adjuntos multimedia disponibles en el historial"><Plus size={19} /></button><textarea rows={1} value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} placeholder="Escribe una respuesta…" /><button type="submit" className="send-button" disabled={sending || !draft.trim()} aria-label="Enviar mensaje"><Send size={17} /></button></form></div>
        </>}
      </section>

      <aside className="detail-panel">{selected ? <>
        <div className="detail-heading"><span>DETALLES DEL CONTACTO</span><button onClick={() => beginContactEdit(selected)} aria-label="Editar contacto"><Pencil size={15} /></button></div>
        <div className="contact-profile"><div className="person-avatar tone-2 profile-avatar">{initials(selected.displayName)}</div><h2>{selected.displayName}</h2><span>{selected.peerPhone || selected.peerUserId || 'Sin teléfono disponible'}</span><button onClick={() => beginContactEdit(selected)}><Pencil size={13} /> Editar nombre</button></div>
        <div className="detail-divider" />
        <div className="detail-section"><div className="section-title"><span>ASISTENTE</span><span className={`agent-state-pill ${agentState?.status !== 'enabled' ? 'paused' : ''}`}><i />{agentState?.status === 'disabled' ? 'Bloqueado' : agentState?.status === 'paused' ? 'Pausado' : 'Activo'}</span></div><p>{agentState?.status === 'disabled' ? 'Desactivado permanentemente desde Contactos.' : agentState?.status === 'paused' ? 'Las respuestas automáticas están detenidas.' : 'El agente puede responder a los mensajes entrantes.'}</p>{agentState?.status !== 'disabled' && <button className="control-button" onClick={() => void toggleAgent()}><Bot size={15} />{agentState?.status === 'paused' ? 'Reactivar agente' : 'Pausar agente'}</button>}<button className="text-control" onClick={() => void resetContext()}><RotateCcw size={14} /> Reiniciar contexto</button></div>
        <div className="detail-divider" />
        <div className="detail-section"><span className="section-eyebrow">CUENTA</span><div className="info-line"><span>Canal</span><b>WhatsApp</b></div><div className="info-line"><span>Número</span><b>{selected.peerPhone || 'No disponible'}</b></div><div className="info-line"><span>Contacto de Meta</span><b>{selected.metaName || 'Sin nombre'}</b></div><div className="info-line"><span>Origen reciente</span><b>{selected.latestMessage.origin === 'CUSTOMER' ? 'Cliente' : selected.latestMessage.origin === 'WHATSAPP_BUSINESS_APP' ? 'App Business' : 'CRM'}</b></div></div>
      </> : <EmptyState icon={Users} title="Ficha de contacto" detail="Selecciona una conversación para consultar y editar los datos del contacto." />}</aside>
    </>}

    {page === 'contacts' && <ContactsPage conversations={conversations} items={filteredConversations} search={search} onSearch={setSearch} onEdit={beginContactEdit} onToggleAgent={(conversation) => void toggleContactAgent(conversation)} />}

    {page === 'pipeline' && <PipelineBoard items={pipelineCards} loading={loadingPipeline} hasMore={pipelineHasMore} onOpen={openConversation} onMove={(id, stage) => void movePipeline(id, stage)} onLose={setLostTarget} onDelete={(item) => void deletePipelineOpportunity(item)} />}

    {page === 'orders' && <OrdersPage view={orderView} orders={orders} loading={loadingOrders} registeringId={registeringOrder} onChangeView={setOrderView} onRegister={(order) => void registerOrder(order)} />}

    {page === 'menu' && <section className="page-workspace menu-page">
      <header className="page-heading"><div><span className="eyebrow">CATÁLOGO DEL NEGOCIO</span><h1>Productos</h1><p>Organiza productos, precios y categorías para el agente y los pedidos.</p></div>{configuration && <div className="version-badge"><span>PUBLICADO</span><b>v{configuration.version}</b></div>}</header>
      {loadingConfiguration || !configurationDraft || !configuration ? <div className="page-loading">Cargando productos…</div> : <div className="menu-layout">
        <div className="menu-main">
          <section className="settings-section"><div className="settings-section-title"><div className="settings-icon violet"><ImageIcon size={17} /></div><div><h2>Imagen del menú</h2><p>Se envía por WhatsApp cuando el cliente solicita el menú.</p></div></div><label className="field-label">URL HTTPS<input type="url" value={configurationDraft.menuImageUrl ?? ''} onChange={(event) => setConfigurationDraft({ ...configurationDraft, menuImageUrl: event.target.value || null })} placeholder="https://…" /></label>{configurationDraft.menuImageUrl && <img className="menu-cover-preview" src={configurationDraft.menuImageUrl} alt="Vista previa del menú oficial" />}</section>
          <section className="settings-section category-management"><div className="settings-section-title"><div className="settings-icon gold"><BookOpen size={17} /></div><div><h2>Categorías</h2><p>Edita el nombre aquí; se actualizará en los productos asignados.</p></div><span className="menu-count">{configurationDraft.menuCategories.length}</span></div>
            <form className="category-add-form" onSubmit={(event) => void addMenuCategory(event)}><input aria-label="Nueva categoría" maxLength={80} value={newMenuCategoryName} onChange={(event) => setNewMenuCategoryName(event.target.value)} placeholder="Ej. Temporada" required /><button className="secondary-button" type="submit"><Plus size={14} /> Agregar categoría</button></form>
            <div className="category-list">{configurationDraft.menuCategories.map((category) => { const count = configurationDraft.menuItems.filter((product) => product.category === category).length; return <div className="category-row" key={category}><input aria-label={`Nombre de categoría ${category}`} defaultValue={category} maxLength={80} onBlur={(event) => { const input = event.currentTarget; if (!renameMenuCategory(category, input.value)) input.value = category; }} /><span>{count} productos</span><button type="button" className="menu-remove" disabled={count > 0 || configurationDraft.menuCategories.length <= 1} title={count > 0 ? 'Mueve primero los productos a otra categoría' : 'Eliminar categoría'} onClick={() => deleteMenuCategory(category)}>Eliminar</button></div>; })}</div>
          </section>
          <section className="settings-section products-section"><div className="settings-section-title"><div className="settings-icon"><Package size={17} /></div><div><h2>Lista de productos</h2><p>Abre un producto para cambiar sus datos y disponibilidad.</p></div><span className="menu-count">{configurationDraft.menuItems.length}</span></div>
            <div className="product-toolbar"><label className="field-label">Categoría<select value={menuCategoryFilter} onChange={(event) => setMenuCategoryFilter(event.target.value)}><option value="all">Todas las categorías</option>{configurationDraft.menuCategories.map((category) => <option key={category}>{category}</option>)}</select></label><button className="primary-button" type="button" disabled={configurationDraft.menuItems.length >= 200} onClick={createNewMenuProduct}><Plus size={15} />Agregar producto</button></div>
            <div className="product-grid">{configurationDraft.menuItems.filter((product) => menuCategoryFilter === 'all' || product.category === menuCategoryFilter).map((product) => <button type="button" className={`product-card ${product.enabled ? '' : 'disabled'}`} key={product.code} onClick={() => setMenuProductEditor({ ...product })}><span className="product-card-category">{product.category}</span><strong>{product.name}</strong><b>Q{product.price}</b><span className="product-card-meta">{product.kind === 'cake' ? 'Pastel' : product.kind === 'instant' ? 'Preparación inmediata' : 'Producto'} · {product.enabled ? 'Disponible' : 'Desactivado'} · {product.metaProductRetailerId ? 'Vinculado a Meta' : 'Sin vínculo Meta'}</span><span className="product-card-edit"><Pencil size={13} /> Editar</span></button>)}{configurationDraft.menuItems.length === 0 && <EmptyState icon={Package} title="Sin productos" detail="Agrega un producto para empezar a organizar el catálogo." />}</div>
          </section>
          <div className="publish-bar menu-publish"><span><ShieldCheck size={15} /> Publicar aplica los cambios al agente y a los pedidos.</span><button type="button" className="primary-button" disabled={savingConfiguration || !configurationDirty} onClick={() => void publishConfiguration()}>{savingConfiguration ? 'Publicando…' : 'Guardar y publicar'}<Check size={16} /></button></div>
        </div>
      </div>}
      {menuProductEditor && configurationDraft && <MenuProductDrawer key={menuProductEditor.code || 'new-product'} product={menuProductEditor} categories={configurationDraft.menuCategories} onSave={saveMenuProduct} onDelete={removeMenuProduct} onClose={() => setMenuProductEditor(null)} onUpload={async (file) => (await api.uploadProductMedia(file)).url} />}
    </section>}

    {page === 'settings' && <section className="page-workspace admin-settings-page">
      <header className="page-heading"><div><span className="eyebrow">ADMINISTRACIÓN SEGURA</span><h1>Ajustes</h1><p>Configura OpenAI y el acceso de prueba del agente. El asistente está disponible desde cualquier sección.</p></div>{configuration && <div className="version-badge"><span>CONFIGURACIÓN</span><b>v{configuration.version}</b></div>}</header>
      {loadingConfiguration || !configuration || !configurationDraft ? <div className="page-loading">Cargando ajustes…</div> : <div className="admin-settings-layout">
        <section className="settings-section openai-key-section"><div className="settings-section-title"><div className="settings-icon gold"><Bot size={17} /></div><div><h2>Modo de prueba del agente</h2><p>Limita las respuestas automáticas a un número mientras validas cambios.</p></div><span className={`key-status ${agentTestMode.enabled ? 'configured' : ''}`}><i />{agentTestMode.enabled ? 'Activo' : 'Inactivo'}</span></div>
          <form className="openai-key-form" onSubmit={(event) => void saveAgentTestMode(event)}><label className="field-label">Número permitido<input type="tel" inputMode="tel" autoComplete="tel" maxLength={32} value={agentTestMode.phoneNumber} onChange={(event) => setAgentTestMode({ ...agentTestMode, phoneNumber: event.target.value })} placeholder="+502 1234 5678" /><small>Incluye el código de país. Los demás mensajes se guardan, pero el agente no les responde.</small></label><div className="tool-toggle"><span><b>Restringir el agente a este número</b><small>Se aplica inmediatamente, sin reiniciar API ni worker.</small></span><button type="button" className={`switch ${agentTestMode.enabled ? 'on' : ''}`} role="switch" aria-checked={agentTestMode.enabled} onClick={() => setAgentTestMode({ ...agentTestMode, enabled: !agentTestMode.enabled })}><i /></button></div><button className="primary-button" disabled={savingAgentTestMode}>{savingAgentTestMode ? 'Guardando…' : 'Guardar modo de prueba'}<Check size={15} /></button></form>
        </section>
        <section className="settings-section openai-key-section"><div className="settings-section-title"><div className="settings-icon violet"><ShieldCheck size={17} /></div><div><h2>OpenAI API key</h2><p>La clave se cifra en el servidor y nunca vuelve a mostrarse.</p></div><span className={`key-status ${openAiKeyConfigured ? 'configured' : ''}`}><i />{openAiKeyConfigured ? 'Configurada' : 'Falta configurar'}</span></div>
          <form className="openai-key-form" onSubmit={(event) => void saveOpenAiKey(event)}><label className="field-label">{openAiKeySavedInDashboard ? 'Pega una nueva clave para reemplazarla' : 'API key'}<input type="password" autoComplete="new-password" value={openAiKey} onChange={(event) => setOpenAiKey(event.target.value)} placeholder={openAiKeySavedInDashboard ? 'Clave guardada · no visible' : 'sk-…'} /></label><button className="primary-button" disabled={savingOpenAiKey || !openAiKey.trim()}>{savingOpenAiKey ? 'Guardando…' : openAiKeySavedInDashboard ? 'Reemplazar clave' : 'Guardar clave'}<Check size={15} /></button>{openAiKeySavedInDashboard && <button type="button" className="secondary-button remove-key-button" disabled={savingOpenAiKey} onClick={() => void clearOpenAiKey()}>Quitar clave guardada</button>}</form>
          <p className="key-security-note">El worker toma los cambios sin reiniciarse. Para cifrar la clave, configura una vez <code>AGENT_SECRETS_ENCRYPTION_KEY</code> en el `.env` del servidor usando un valor aleatorio de 64 caracteres hexadecimales.</p>
        </section>
      </div>}
    </section>}

    {page === 'agent' && <section className="page-workspace agent-page"><header className="page-heading"><div><span className="eyebrow">CONFIGURACIÓN Y CONOCIMIENTO</span><h1>Agente</h1><p>Actualiza instrucciones y datos de referencia. Cada publicación queda en el historial.</p></div><div className="agent-heading-actions"><button type="button" className="secondary-button" disabled={!configurationDraft || !openAiKeyConfigured} onClick={() => { setAgentTestError(''); setAgentTestOpen(true); }}><MessageSquare size={15} />Probar agente</button>{configuration && <div className="version-badge"><span>PUBLICADA</span><b>v{configuration.version}</b></div>}</div></header>{loadingConfiguration || !configurationDraft || !configuration ? <div className="page-loading">Cargando configuración…</div> : <div className="agent-settings-layout"><form className="agent-settings-form" onSubmit={(event) => void publishConfiguration(event)}><div className="settings-section"><div className="settings-section-title"><div className="settings-icon"><Sparkles size={17} /></div><div><h2>Comportamiento</h2><p>Personaliza el estilo y la forma de atender.</p></div></div><label className="field-label">Modelo de OpenAI<input maxLength={100} value={configurationDraft.model} onChange={(event) => setConfigurationDraft({ ...configurationDraft, model: event.target.value })} placeholder="gpt-6-luna" /><small>Usa un identificador disponible en tu proyecto de OpenAI.</small></label><label className="field-label">Instrucciones adicionales<textarea rows={7} maxLength={20_000} value={configurationDraft.instructions} onChange={(event) => setConfigurationDraft({ ...configurationDraft, instructions: event.target.value })} placeholder="Tono, preferencias y contexto adicional para el agente…" /><small>Las protecciones técnicas y validaciones de datos siguen activas automáticamente.</small></label><label className="field-label">Reglas operativas<textarea rows={10} maxLength={30_000} value={configurationDraft.operationalRules} onChange={(event) => setConfigurationDraft({ ...configurationDraft, operationalRules: event.target.value })} placeholder="Anticipación, urgencias, fotos, pedidos y cuándo transferir al personal…" /><small>Estas reglas comerciales llegan al agente y también las puede revisar y editar el asistente administrativo. {configurationDraft.operationalRules.length.toLocaleString('es-GT')} / 30,000 caracteres.</small></label></div>
        <div className="settings-section"><div className="settings-section-title"><div className="settings-icon blue"><FileText size={17} /></div><div><h2>Conocimiento del negocio</h2><p>Esta información reemplaza el documento usado como referencia inicial.</p></div></div><label className="field-label">Documento de referencia<textarea className="knowledge-editor" rows={22} maxLength={60_000} value={configurationDraft.knowledge} onChange={(event) => setConfigurationDraft({ ...configurationDraft, knowledge: event.target.value })} /><small>{configurationDraft.knowledge.length.toLocaleString('es-GT')} / 60,000 caracteres</small></label></div>
        <div className="settings-section"><div className="settings-section-title"><div className="settings-icon gold"><WandSparkles size={17} /></div><div><h2>Herramientas</h2><p>Activa las acciones de negocio disponibles para el agente.</p></div></div><div className="tool-toggle"><span><b>Enviar imagen del menú</b><small>Envía la imagen de menú cuando el cliente la solicita.</small></span><button type="button" className={`switch ${configurationDraft.tools.send_catalog_image ? 'on' : ''}`} role="switch" aria-checked={configurationDraft.tools.send_catalog_image} onClick={() => setConfigurationDraft({ ...configurationDraft, tools: { ...configurationDraft.tools, send_catalog_image: !configurationDraft.tools.send_catalog_image } })}><i /></button></div><div className="tool-toggle"><span><b>Registrar pedidos</b><small>Guarda pedidos aceptados y calcula el total desde el catálogo.</small></span><button type="button" className={`switch ${configurationDraft.tools.create_customer_order ? 'on' : ''}`} role="switch" aria-checked={configurationDraft.tools.create_customer_order} onClick={() => setConfigurationDraft({ ...configurationDraft, tools: { ...configurationDraft.tools, create_customer_order: !configurationDraft.tools.create_customer_order } })}><i /></button></div><div className="tool-toggle"><span><b>Transferir al equipo</b><small>Herramienta esencial para casos que necesitan revisión humana.</small></span><button type="button" className="switch on locked" role="switch" aria-checked="true" disabled title="Siempre activa por seguridad"><i /></button></div></div>
        <section className="settings-section custom-tools-section"><div className="settings-section-title"><div className="settings-icon gold"><WandSparkles size={17} /></div><div><h2>Herramientas personalizadas</h2><p>Define qué puede hacer el agente y qué datos debe completar.</p></div><button type="button" className="primary-button" disabled={configurationDraft.customTools.length >= 25} onClick={createNewCustomTool}><Plus size={14} />Agregar herramienta</button></div><p className="custom-tools-security">Las acciones de WhatsApp se envían mediante Meta. Las solicitudes HTTP solo permiten dominios listados en <code>AGENT_HTTP_ALLOWED_HOSTS</code> del API y worker. Para credenciales usa referencias <code>{'{{secret:ENV_NAME}}'}</code>; nunca escribas una clave directamente.</p><div className="custom-tool-list">{configurationDraft.customTools.map((tool) => <button type="button" key={tool.id} className={`custom-tool-card ${tool.enabled ? '' : 'disabled'}`} onClick={() => setCustomToolEditor({ ...tool, parameters: tool.parameters.map((parameter) => ({ ...parameter, enumValues: [...parameter.enumValues] })), action: tool.action.type === 'http_request' ? { ...tool.action, headers: tool.action.headers.map((header) => ({ ...header })) } : { ...tool.action } })}><span className="custom-tool-card-icon"><WandSparkles size={15} /></span><span className="custom-tool-card-main"><b>{tool.name}</b><small>{tool.description}</small></span><span className="custom-tool-badge">{tool.action.type === 'http_request' ? `${tool.action.method} · HTTP` : tool.action.type === 'send_message' ? 'Meta · texto' : tool.action.type === 'send_image' ? 'Meta · imagen' : 'Meta · texto + imagen'}</span><span className={`custom-tool-status ${tool.enabled ? 'active' : ''}`}>{tool.enabled ? 'Activa' : 'Pausada'}</span></button>)}{configurationDraft.customTools.length === 0 && <div className="custom-tools-empty">Todavía no hay herramientas personalizadas. El asistente también puede preparar una propuesta desde el chat flotante.</div>}</div></section>
        <div className="publish-bar"><span><ShieldCheck size={15} /> Publicar aplica la configuración en el siguiente mensaje.</span><button className="primary-button" disabled={savingConfiguration || !configurationDirty}>{savingConfiguration ? 'Publicando…' : 'Guardar y publicar'}<Check size={16} /></button></div>
      </form><aside className="version-history"><div className="history-heading"><div><h2>Historial</h2><p>Publicaciones anteriores</p></div><span>{history.length}</span></div>{history.map((revision) => <article className={`revision-card ${revision.version === configuration.version ? 'latest' : ''}`} key={revision.version}><div className="revision-timeline"><i /></div><div className="revision-body"><div className="revision-title"><b>Versión {revision.version}</b>{revision.version === configuration.version && <span>ACTUAL</span>}</div><time>{new Date(revision.createdAt).toLocaleString('es-GT', { dateStyle: 'medium', timeStyle: 'short' })}</time><small>{revision.updatedBy || 'Sistema'} · {revision.model}</small>{revision.version !== configuration.version && <button disabled={restoringVersion !== null} onClick={() => void restoreConfiguration(revision)}><RotateCcw size={12} />{restoringVersion === revision.version ? 'Restaurando…' : 'Restaurar versión'}</button>}</div></article>)}</aside></div>}{customToolEditor && <CustomToolEditor tool={customToolEditor} onSave={saveCustomTool} onDelete={removeCustomTool} onClose={() => setCustomToolEditor(null)} />}</section>}

    <button type="button" className={`admin-chat-launcher ${adminChatOpen ? 'open' : ''}`} onClick={() => { const opening = !adminChatOpen; setAdminChatOpen(opening); if (opening && !configuration) void loadConfiguration(); }} aria-label={adminChatOpen ? 'Cerrar asistente' : 'Abrir asistente de configuración'}><MessageSquare size={19} /><span>Asistente</span>{adminProposal && <i />}</button>
    {adminChatOpen && <aside className="admin-chat-float" aria-label="Asistente de configuración">
      <header><div className="admin-chat-float-title"><span className="settings-icon gold"><Sparkles size={16} /></span><span><b>Asistente de configuración</b><small>{adminProposal ? 'Hay una propuesta pendiente' : 'Disponible en todo el dashboard'}</small></span></div><div className="admin-chat-float-actions"><button type="button" className="secondary-button" disabled={adminAssistantBusy} onClick={startNewAdminChat}><Plus size={13} />Nuevo chat</button><button type="button" className="icon-button" onClick={() => setAdminChatOpen(false)} aria-label="Cerrar asistente"><X size={17} /></button></div></header>
      <label className="admin-chat-context">Contexto de análisis<select value={adminConversationContextId ?? ''} onChange={(event) => setAdminConversationContextId(event.target.value || null)}><option value="">Sin conversación adjunta</option>{conversations.map((conversation) => <option key={conversation.id} value={conversation.id}>{conversation.displayName} · {conversation.peerPhone || conversation.peerUserId || 'sin número'}</option>)}</select><small>Si la adjuntas, el asistente revisará sus últimos 100 mensajes al responder.</small></label>
      <div className="admin-chat-messages">{adminMessages.length === 0 && <div className="admin-chat-empty"><MessageCircle size={22} /><b>¿Qué quieres mejorar?</b><span>Pide una revisión del tono, respuestas, precios, continuidad o del uso de herramientas.</span></div>}{adminMessages.map((message, index) => <article className={`admin-chat-message ${message.role}`} key={`${message.role}-${index}`}><span>{message.role === 'user' ? 'Tú' : 'Asistente'}</span><div className="admin-chat-message-body">{message.role === 'assistant' ? <ReactMarkdown remarkPlugins={[remarkGfm]}>{message.content}</ReactMarkdown> : message.content}</div></article>)}{adminAssistantBusy && <div className="admin-chat-thinking"><i /><i /><i /> Revisando contexto…</div>}</div>
      {adminProposal && <div className="admin-proposal"><div><b>Propuesta lista para revisar</b><span>{configuration ? changedConfigurationLabels(configuration, adminProposal).join(' · ') || 'Sin cambios detectados' : 'Cargando configuración…'}</span></div><button type="button" className="secondary-button" onClick={() => setAdminProposal(null)}>Descartar</button><button type="button" className="primary-button" disabled={!configuration} onClick={() => setProposalReviewOpen(true)}>Revisar propuesta</button></div>}
      <form className="admin-chat-form" onSubmit={(event) => void sendAdminAssistantMessage(event)}><textarea rows={2} maxLength={3000} value={adminMessageDraft} onChange={(event) => setAdminMessageDraft(event.target.value)} placeholder={openAiKeyConfigured ? 'Describe el cambio que necesitas…' : 'Configura primero la API key en Ajustes'} disabled={!openAiKeyConfigured || adminAssistantBusy} /><button type="submit" className="primary-button" disabled={!openAiKeyConfigured || adminAssistantBusy || !adminMessageDraft.trim()} aria-label="Enviar solicitud"><Send size={16} /></button></form>
      <small className="admin-chat-footnote">Las propuestas solo se aplican cuando revisas y publicas los cambios.</small>
    </aside>}
    {agentTestOpen && <div className="modal-backdrop agent-test-backdrop" onClick={() => setAgentTestOpen(false)}><section className="agent-test-dialog" role="dialog" aria-modal="true" aria-labelledby="agent-test-title" onClick={(event) => event.stopPropagation()}><header><div><span className="eyebrow">SIMULACIÓN PRIVADA</span><h2 id="agent-test-title">Probar agente</h2><p>Usa la configuración que tienes ahora, incluso los cambios sin publicar.</p></div><div className="agent-test-actions"><button type="button" className="secondary-button" disabled={agentTestBusy} onClick={() => { setAgentTestMessages([]); setAgentTestDraft(''); setAgentTestError(''); }}><Plus size={14} />Nuevo chat</button><button type="button" className="icon-button" onClick={() => setAgentTestOpen(false)} aria-label="Cerrar"><X size={18} /></button></div></header><div className="agent-test-safety"><ShieldCheck size={15} /><span><b>Sin efectos reales.</b> Imágenes, pedidos, handoffs y herramientas personalizadas solo se simulan.</span></div><div className="agent-test-messages" ref={agentTestMessagesRef} role="log" aria-live="polite">{agentTestMessages.length === 0 && <div className="admin-chat-empty"><MessageCircle size={22} /><b>Prueba una conversación</b><span>Escribe como si fueras un cliente. Esta sesión no aparece en WhatsApp ni se guarda en el CRM.</span></div>}{agentTestMessages.map((message, index) => <article className={`admin-chat-message ${message.role}`} key={`${message.role}-${index}`}><span>{message.role === 'user' ? 'Cliente' : 'Agente'}</span><div className="admin-chat-message-body">{message.role === 'assistant' ? <ReactMarkdown remarkPlugins={[remarkGfm]}>{message.content}</ReactMarkdown> : message.content}</div></article>)}{agentTestBusy && <div className="admin-chat-thinking"><i /><i /><i /> Generando respuesta…</div>}</div>{agentTestError && <div className="agent-test-error" role="alert">{agentTestError}</div>}<form className="agent-test-form" onSubmit={(event) => void sendAgentTestMessage(event)}><textarea rows={2} maxLength={3000} value={agentTestDraft} onChange={(event) => setAgentTestDraft(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} placeholder="Escribe un mensaje de prueba…" disabled={agentTestBusy} /><button type="submit" className="primary-button" disabled={agentTestBusy || !agentTestDraft.trim()} aria-label="Enviar mensaje de prueba"><Send size={16} /></button></form></section></div>}
    {agentTraceOpen && selected && <div className="agent-trace-backdrop" onClick={() => setAgentTraceOpen(false)}><aside className="agent-trace-panel" role="dialog" aria-modal="true" aria-labelledby="agent-trace-title" onClick={(event) => event.stopPropagation()}><header><div><span className="eyebrow">REGISTRO INTERNO · {selected.displayName}</span><h2 id="agent-trace-title">Actividad del agente</h2><p>Herramientas, resultados y errores por mensaje. No guarda el contenido completo del chat.</p></div><button className="icon-button" onClick={() => setAgentTraceOpen(false)} aria-label="Cerrar actividad"><X size={18} /></button></header><div className="agent-trace-toolbar"><span><Activity size={14} />{agentTraceEvents.length} eventos recientes</span><button className={agentTraceErrorsOnly ? 'active' : ''} onClick={() => setAgentTraceErrorsOnly((current) => !current)}>{agentTraceErrorsOnly ? 'Ver todos' : 'Solo errores'}</button></div>{agentTraceError && <div className="agent-trace-error">{agentTraceError}</div>}<div className="agent-trace-list">{agentTraceCursor && <button className="agent-trace-older" disabled={agentTraceLoading} onClick={() => void loadOlderAgentTrace()}>{agentTraceLoading ? 'Cargando…' : 'Cargar actividad anterior'}</button>}{agentTraceLoading && agentTraceEvents.length === 0 ? <div className="agent-trace-empty">Cargando actividad…</div> : agentTraceEvents.filter((item) => !agentTraceErrorsOnly || item.level === 'ERROR' || item.level === 'WARNING').map((item) => <article className={`agent-trace-event ${item.level.toLowerCase()}`} key={item.id}><div className="agent-trace-marker"><i /></div><div className="agent-trace-content"><div className="agent-trace-event-head"><b>{item.summary}</b><time>{new Date(item.createdAt).toLocaleString('es-GT', { dateStyle: 'short', timeStyle: 'medium' })}</time></div><span className="agent-trace-meta">{item.event}{item.jobId ? ` · mensaje ${item.jobId}` : ''}</span>{item.details && <details><summary>Ver detalles</summary><pre>{JSON.stringify(item.details, null, 2)}</pre></details>}</div></article>)}{agentTraceEvents.length === 0 && !agentTraceLoading && !agentTraceError && <div className="agent-trace-empty">Aún no hay eventos del agente en esta conversación.</div>}</div><footer><button className="secondary-button" onClick={() => selectedId && void refreshAgentTrace(selectedId, true)} disabled={agentTraceLoading}>Actualizar actividad</button></footer></aside></div>}
    {proposalReviewOpen && adminProposal && configuration && <div className="modal-backdrop proposal-review-backdrop" onClick={() => setProposalReviewOpen(false)}><section className="proposal-review-dialog" role="dialog" aria-modal="true" aria-labelledby="proposal-review-title" onClick={(event) => event.stopPropagation()}><header><div><span className="eyebrow">REVISIÓN DE CAMBIOS</span><h2 id="proposal-review-title">Propuesta del asistente</h2><p>Revisa lo que cambiará en la versión {configuration.version + 1} antes de publicarla.</p></div><button className="icon-button" onClick={() => setProposalReviewOpen(false)} aria-label="Cerrar"><X size={18} /></button></header><div className="proposal-change-list">{configurationProposalChanges(configuration, adminProposal).map((change, index) => <article className="proposal-change" key={`${change.label}-${index}`}><b>{change.label}</b><div><span>Actual</span><pre>{change.before}</pre></div><div><span>Propuesto</span><pre>{change.after}</pre></div></article>)}{configurationProposalChanges(configuration, adminProposal).length === 0 && <p>No hay cambios para publicar.</p>}</div><footer><button type="button" className="secondary-button" onClick={() => setProposalReviewOpen(false)}>Seguir editando</button><button type="button" className="secondary-button" onClick={() => { setAdminProposal(null); setProposalReviewOpen(false); }}>Descartar propuesta</button><button type="button" className="primary-button" disabled={savingConfiguration || configurationProposalChanges(configuration, adminProposal).length === 0} onClick={() => void applyAdminProposal()}>{savingConfiguration ? 'Publicando…' : 'Aprobar y publicar'}<Check size={15} /></button></footer></section></div>}
    {contactEdit && <div className="modal-backdrop" onClick={() => setContactEdit(null)}><section className="contact-modal" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}><header><div><span className="eyebrow">CONTACTO</span><h2>Editar nombre</h2></div><button className="icon-button" onClick={() => setContactEdit(null)} aria-label="Cerrar"><X size={18} /></button></header><p>El nombre personalizado será visible para todos los administradores.</p><form onSubmit={(event) => void saveContact(event)}><label className="field-label">Nombre visible<input autoFocus maxLength={160} value={contactName} onChange={(event) => setContactName(event.target.value)} placeholder={contactEdit.metaName || contactEdit.peerPhone || 'Nombre del contacto'} /></label><small>{contactEdit.metaName ? `Nombre de WhatsApp: ${contactEdit.metaName}` : 'No hay nombre de perfil de WhatsApp.'} Vacía el campo para volver al nombre o número original.</small><footer><button type="button" className="secondary-button" onClick={() => setContactEdit(null)}>Cancelar</button><button className="primary-button" disabled={savingContact}>{savingContact ? 'Guardando…' : 'Guardar nombre'}</button></footer></form></section></div>}
    {lostTarget && <div className="modal-backdrop" onClick={() => setLostTarget(null)}><section className="contact-modal pipeline-lost-dialog" role="dialog" aria-modal="true" aria-labelledby="pipeline-lost-title" onClick={(event) => event.stopPropagation()}><header><div><span className="eyebrow">PIPELINE</span><h2 id="pipeline-lost-title">Marcar como perdido</h2></div><button className="icon-button" onClick={() => setLostTarget(null)} aria-label="Cerrar"><X size={18}/></button></header><p>El motivo se guardará como nota interna para el equipo.</p><label className="field-label">Motivo<select value={lostReason} onChange={(event) => setLostReason(event.target.value as PipelineLostReason)}>{pipelineLostReasons.map((reason) => <option key={reason.id} value={reason.id}>{reason.label}</option>)}</select></label><footer><button className="secondary-button" onClick={() => setLostTarget(null)}>Cancelar</button><button className="primary-button" onClick={() => { void movePipeline(lostTarget.id, 'LOST', lostReason); setLostTarget(null); }}>Confirmar</button></footer></section></div>}
    {imagePreviewUrl && <div className="image-dialog-backdrop" onClick={() => setImagePreviewUrl(null)}><section className="image-dialog" role="dialog" aria-modal="true" aria-label="Vista previa de imagen" onClick={(event) => event.stopPropagation()}><button type="button" className="image-dialog-close" onClick={() => setImagePreviewUrl(null)} aria-label="Cerrar imagen"><X size={20} /></button><img src={imagePreviewUrl} alt="Imagen del mensaje ampliada" /></section></div>}

    {(notice || error) && <div className={`toast ${error ? 'error' : ''}`} role="status"><span>{error || notice}</span><button onClick={() => { setError(''); setNotice(''); }} aria-label="Cerrar"><X size={15} /></button></div>}

  </main>;
}
