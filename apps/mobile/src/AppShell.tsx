import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import { PushNotifications } from '@capacitor/push-notifications';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Bot, CheckCheck, ChevronLeft, CircleHelp, MoreHorizontal, Pencil, Send, Settings2, ShieldCheck, Sparkles, UserRound, X } from 'lucide-react';
import { api, type AgentState, type Conversation, type ConversationActivity, type ConversationMessage, type CustomerOrder, type PipelineCard, type PipelineLostReason, type PipelineStage } from './lib/api';
import { clearSession, readSession } from './lib/session';
import { Button } from './components/ui/button';
import { ConversationSidebar } from './components/ConversationSidebar';
import { AdminDrawer, type PushState } from './components/AdminDrawer';
import { MobileNavigation } from './components/MobileNavigation';
import type { StaffUser } from './pages/LoginPage';
import { stages, lostReasons } from './lib/pipeline-metadata';
import { formatTime, initials, messageText } from './lib/presentation';
import type { WorkspaceView } from './types';

const LoginPage = lazy(() => import('./pages/LoginPage').then((module) => ({ default: module.LoginPage })));
const OrdersPage = lazy(() => import('./pages/OrdersPage').then((module) => ({ default: module.OrdersPage })));
const PipelinePage = lazy(() => import('./pages/PipelinePage').then((module) => ({ default: module.PipelinePage })));
const ConversationMedia = lazy(() => import('./components/ConversationMedia').then((module) => ({ default: module.ConversationMedia })));

export default function AppShell() {
  const location = useLocation();
  const navigate = useNavigate();
  const routeParts = location.pathname.split('/').filter(Boolean);
  const routeSection = routeParts[0];
  const workspaceView: WorkspaceView = routeSection === 'orders' ? 'orders' : routeSection === 'pipeline' ? 'pipeline' : 'inbox';
  const selectedId = workspaceView === 'inbox' && routeParts.length > 1 ? decodeURIComponent(routeParts[1]) : null;
  const setWorkspaceView = (view: WorkspaceView) => navigate(view === 'inbox' ? '/inbox' : `/${view}`);
  const setSelectedId = (id: string | null) => {
    if (id) navigate(`/inbox/${encodeURIComponent(id)}`);
    else if (selectedId) navigate('/inbox');
  };
  const [user, setUser] = useState<StaffUser | null>(null);
  const [ready, setReady] = useState(false);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [messages, setMessages] = useState<ConversationMessage[]>([]);
  const [activities, setActivities] = useState<ConversationActivity[]>([]);
  const [pipelineCards, setPipelineCards] = useState<PipelineCard[]>([]);
  const [pipelineLoading, setPipelineLoading] = useState(false);
  const [pipelineHasMore, setPipelineHasMore] = useState(false);
  const [lostTarget, setLostTarget] = useState<PipelineCard | null>(null);
  const [lostReason, setLostReason] = useState<PipelineLostReason>('NO_RESPONSE');
  const [messageCursor, setMessageCursor] = useState<string | null>(null);
  const [loadingOlderMessages, setLoadingOlderMessages] = useState(false);
  const [agentState, setAgentState] = useState<AgentState | null>(null);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'agent' | 'human'>('all');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [showAdmin, setShowAdmin] = useState(false);
  const [agentTestMode, setAgentTestMode] = useState({ enabled: false, phoneNumber: '' });
  const [savingTestMode, setSavingTestMode] = useState(false);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [nameEditorOpen, setNameEditorOpen] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [savingName, setSavingName] = useState(false);
  const [orderView, setOrderView] = useState<'pending' | 'registered'>('pending');
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [registeringOrderId, setRegisteringOrderId] = useState<string | null>(null);
  const [pushState, setPushState] = useState<PushState>('inactive');
  const lastReadWamid = useRef(new Map<string, string>());
  const pushToken = useRef<string | null>(null);
  const messageHistoryRef = useRef<HTMLDivElement>(null);
  const stickToBottomRef = useRef(true);
  const preserveScrollRef = useRef<{ height: number; top: number } | null>(null);
  const backStateRef = useRef({ selectedId, workspaceView, imagePreviewUrl, nameEditorOpen, lostTarget, showAdmin, menuOpen });
  backStateRef.current = { selectedId, workspaceView, imagePreviewUrl, nameEditorOpen, lostTarget, showAdmin, menuOpen };

  useEffect(() => {
    if (!imagePreviewUrl) return;
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setImagePreviewUrl(null); };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [imagePreviewUrl]);

  const selected = conversations.find((item) => item.id === selectedId) ?? null;
  const visibleConversations = useMemo(() => conversations.filter((item) => {
    const label = item.displayName || item.peerPhone || item.peerUserId || 'Contacto';
    const matchesSearch = `${label} ${messageText(item.latestMessage)}`.toLowerCase().includes(search.toLowerCase());
    const matchesFilter = filter === 'all' || (filter === 'agent' ? item.agentStatus?.status === 'enabled' : item.agentStatus?.status !== 'enabled');
    return matchesSearch && matchesFilter;
  }), [conversations, search, filter]);

  const loadConversations = useCallback(async () => {
    const result = await api.conversations();
    setConversations(result.items);
  }, []);

  const loadOrders = useCallback(async (view = orderView) => {
    setLoadingOrders(true);
    try { setOrders((await api.orders(view)).items); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'No se pudieron cargar los pedidos'); }
    finally { setLoadingOrders(false); }
  }, [orderView]);

  const loadPipeline = useCallback(async () => {
    setPipelineLoading(true);
    try { const result = await api.pipeline(); setPipelineCards(result.items); setPipelineHasMore(result.hasMore); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'No se pudo cargar el pipeline'); }
    finally { setPipelineLoading(false); }
  }, []);

  async function movePipeline(id: string, stage: PipelineStage, reason: PipelineLostReason | null = null) {
    try { await api.movePipeline(id, stage, reason); await Promise.all([loadPipeline(), loadConversations()]); if (selectedId === id) await loadDetail(id); setNotice(`Conversación movida a ${stages.find((item) => item.id === stage)?.label ?? stage}`); }
    catch (error) { setError(error instanceof Error ? error.message : 'No se pudo mover la conversación'); }
  }

  async function deletePipelineOpportunity(card: PipelineCard) {
    if (!window.confirm(`¿Quitar a ${card.displayName} del pipeline? La conversación y sus mensajes se conservarán.`)) return;
    try { await api.deletePipeline(card.id); await Promise.all([loadPipeline(), loadConversations()]); setNotice('Oportunidad quitada del pipeline'); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'No se pudo quitar del pipeline'); }
  }

  const loadDetail = useCallback(async (id: string, showSpinner = false) => {
    if (showSpinner) setLoadingMessages(true);
    try {
      const [page, status, activityPage] = await Promise.all([api.messages(id), api.agent(id).catch(() => null), api.activities(id).catch(() => ({ items: [], nextCursor: null }))]);
      const latest = [...page.items].reverse();
      const history = messageHistoryRef.current;
      if (showSpinner) {
        stickToBottomRef.current = true;
        preserveScrollRef.current = null;
      }
      else if (history) stickToBottomRef.current = history.scrollHeight - history.scrollTop - history.clientHeight < 100;
      setMessages((current) => {
        const latestIds = new Set(latest.map((message) => message.wamid));
        return [...current.filter((message) => !latestIds.has(message.wamid)), ...latest];
      });
      setMessageCursor(page.nextCursor);
      setAgentState(status);
      setActivities(activityPage.items.slice().reverse());
      const latestIncoming = page.items.find((item) => item.origin === 'CUSTOMER');
      if (latestIncoming && lastReadWamid.current.get(id) !== latestIncoming.wamid) {
        void api.markRead(id, latestIncoming.wamid).then(() => {
          lastReadWamid.current.set(id, latestIncoming.wamid);
          return loadConversations();
        }).catch(() => undefined);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'No se pudo cargar el chat');
    } finally {
      if (showSpinner) setLoadingMessages(false);
    }
  }, [loadConversations]);

  const loadOlderMessages = useCallback(async () => {
    if (!selectedId || !messageCursor || loadingOlderMessages) return;
    const history = messageHistoryRef.current;
    if (history) preserveScrollRef.current = { height: history.scrollHeight, top: history.scrollTop };
    setLoadingOlderMessages(true);
    try {
      const page = await api.messages(selectedId, messageCursor);
      setMessages((current) => {
        const existing = new Set(current.map((message) => message.wamid));
        const older = page.items.slice().reverse().filter((message) => !existing.has(message.wamid));
        return [...older, ...current];
      });
      setMessageCursor(page.nextCursor);
      stickToBottomRef.current = false;
    } catch (reason) {
      preserveScrollRef.current = null;
      setError(reason instanceof Error ? reason.message : 'No se pudo cargar el historial anterior');
    } finally { setLoadingOlderMessages(false); }
  }, [selectedId, messageCursor, loadingOlderMessages]);

  useEffect(() => {
    void (async () => {
      try {
        const token = await readSession();
        if (token) setUser(await api.me());
      } catch { await clearSession(); }
      setReady(true);
    })();
  }, []);

  useEffect(() => {
    if (!ready) return;
    if (!user && location.pathname !== '/login') navigate('/login', { replace: true });
    else if (user && location.pathname === '/login') navigate('/inbox', { replace: true });
    else if (location.pathname === '/') navigate(user ? '/inbox' : '/login', { replace: true });
    else if (!['/login', '/inbox', '/orders', '/pipeline'].includes(location.pathname) && !/^\/inbox\/[^/]+$/.test(location.pathname)) navigate(user ? '/inbox' : '/login', { replace: true });
  }, [ready, user, location.pathname, navigate]);

  useEffect(() => {
    if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') return;
    let active = true;
    let removeListener: (() => void) | undefined;
    void CapacitorApp.addListener('backButton', ({ canGoBack }) => {
      const state = backStateRef.current;
      if (state.imagePreviewUrl) { setImagePreviewUrl(null); return; }
      if (state.nameEditorOpen) { setNameEditorOpen(false); return; }
      if (state.lostTarget) { setLostTarget(null); return; }
      if (state.showAdmin) { setShowAdmin(false); return; }
      if (state.menuOpen) { setMenuOpen(false); return; }
      if (state.selectedId) { navigate('/inbox'); return; }
      if (state.workspaceView !== 'inbox') { navigate('/inbox'); return; }
      if (canGoBack) navigate(-1);
      else void CapacitorApp.exitApp();
    }).then((listener) => {
      if (active) removeListener = () => { void listener.remove(); };
      else void listener.remove();
    });
    return () => { active = false; removeListener?.(); };
  }, [navigate]);

  useEffect(() => {
    if (!user) return;
    let alive = true;
    const refresh = async () => {
      try { await loadConversations(); }
      catch (reason) { if (alive) setError(reason instanceof Error ? reason.message : 'No se pudo actualizar la bandeja'); }
    };
    void refresh();
    const timer = window.setInterval(() => { void refresh(); }, 7000);
    return () => { alive = false; window.clearInterval(timer); };
  }, [user, loadConversations]);

  useEffect(() => {
    if (!selectedId || !user) return;
    void loadDetail(selectedId, true);
    const timer = window.setInterval(() => { void loadDetail(selectedId); }, 5000);
    return () => window.clearInterval(timer);
  }, [selectedId, user, loadDetail]);

  useEffect(() => {
    if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') setPushState('inactive');
    else setPushState('unavailable');
  }, []);

  useEffect(() => {
    if (workspaceView === 'orders' && user) void loadOrders();
    if (workspaceView === 'pipeline' && user) void loadPipeline();
  }, [workspaceView, orderView, user, loadOrders, loadPipeline]);

  useEffect(() => {
    if (!showAdmin || !user) return;
    void api.agentTestMode().then(setAgentTestMode)
      .catch((reason) => setError(reason instanceof Error ? reason.message : 'No se pudo cargar el modo de prueba'));
  }, [showAdmin, user]);

  useEffect(() => {
    if (!user || !Capacitor.isNativePlatform()) return;
    let active = true;
    const registration = PushNotifications.addListener('registration', ({ value }) => {
      if (!active) return;
      pushToken.current = value;
      void api.registerPushDevice(value, Capacitor.getPlatform() === 'ios' ? 'IOS' : 'ANDROID')
        .then(() => setPushState('enabled'))
        .catch(() => setPushState('failed'));
    });
    const registrationError = PushNotifications.addListener('registrationError', () => {
      if (active) setPushState('failed');
    });
    const received = PushNotifications.addListener('pushNotificationReceived', () => {
      void loadConversations();
    });
    const action = PushNotifications.addListener('pushNotificationActionPerformed', async ({ notification }) => {
      const conversationId = notification.data?.conversationId;
      if (typeof conversationId !== 'string') return;
      setWorkspaceView('inbox');
      try {
        const result = await api.conversations();
        setConversations(result.items);
        if (result.items.some((item) => item.id === conversationId)) setSelectedId(conversationId);
      } catch { setError('No se pudo abrir la conversación desde la notificación'); }
    });
    void PushNotifications.checkPermissions().then((permission) => {
      if (active && permission.receive === 'granted') void PushNotifications.register();
    }).catch(() => undefined);
    return () => {
      active = false;
      void Promise.all([registration, registrationError, received, action].map(async (listener) => (await listener).remove()));
    };
  }, [user, loadConversations]);

  useLayoutEffect(() => {
    const history = messageHistoryRef.current;
    if (!history) return;
    const previous = preserveScrollRef.current;
    if (previous) {
      history.scrollTop = previous.top + history.scrollHeight - previous.height;
      preserveScrollRef.current = null;
    } else if (stickToBottomRef.current) {
      history.scrollTop = history.scrollHeight;
      stickToBottomRef.current = false;
    }
  }, [messages, activities, selectedId]);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 2600);
    return () => window.clearTimeout(timer);
  }, [notice]);

  async function sendMessage(event: FormEvent) {
    event.preventDefault();
    const text = draft.trim();
    if (!selectedId || !text || sending) return;
    setSending(true);
    setError('');
    try {
      await api.send(selectedId, text);
      setDraft('');
      await Promise.all([loadDetail(selectedId), loadConversations()]);
      setNotice('Mensaje enviado · tomaste el control de esta conversación');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'No se pudo enviar el mensaje');
    } finally { setSending(false); }
  }

  function openPipelineCard(card: PipelineCard) { setConversations((current) => [card, ...current.filter((item) => item.id !== card.id)]); setWorkspaceView('inbox'); setSelectedId(card.id); setMessages([]); setActivities([]); setMessageCursor(null); stickToBottomRef.current = true; }

  async function toggleAgent() {
    if (!selectedId) return;
    if (agentState?.status === 'disabled') { setError('Este contacto tiene el agente bloqueado permanentemente.'); return; }
    try {
      const state = agentState?.status === 'paused' ? await api.resumeAgent(selectedId) : await api.pauseAgent(selectedId);
      setAgentState(state);
      setNotice(state.status === 'paused' ? 'Agente pausado para este chat' : 'Agente reactivado para este chat');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'No se pudo cambiar el agente'); }
  }

  async function toggleContactAgent() {
    if (!selectedId || !agentState) return;
    const disabled = agentState.status !== 'disabled';
    try {
      const state = await api.setContactAgentDisabled(selectedId, disabled);
      setAgentState(state);
      await loadConversations();
      setMenuOpen(false);
      setNotice(disabled ? 'Agente desactivado permanentemente para este contacto' : 'Agente habilitado para este contacto');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'No se pudo actualizar el agente del contacto'); }
  }

  async function resetContext() {
    if (!selectedId) return;
    try {
      const state = await api.resetContext(selectedId);
      setAgentState(state);
      setMenuOpen(false);
      setNotice('Contexto del agente reiniciado');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'No se pudo reiniciar el contexto'); }
  }

  function openNameEditor() {
    if (!selected) return;
    setNameDraft(selected.customName ?? '');
    setMenuOpen(false);
    setNameEditorOpen(true);
  }

  async function saveContactName(event: FormEvent) {
    event.preventDefault();
    if (!selected || savingName) return;
    setSavingName(true);
    setError('');
    try {
      const names = await api.setContactName(selected.id, nameDraft.trim() || null);
      setConversations((current) => current.map((conversation) => conversation.id === selected.id
        ? { ...conversation, ...names }
        : conversation));
      setNameEditorOpen(false);
      setNotice(names.customName ? 'Nombre del contacto actualizado' : 'Se restauró el nombre de WhatsApp');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'No se pudo guardar el nombre');
    } finally { setSavingName(false); }
  }

  async function logout() {
    if (pushToken.current) {
      try { await api.removePushDevice(pushToken.current); } catch { /* Device cleanup can be retried after the next login. */ }
      pushToken.current = null;
    }
    try { await api.logout(); } catch { /* The server session may already have expired. */ }
    await clearSession();
    setUser(null);
    setConversations([]);
    setSelectedId(null);
  }

  async function enablePushNotifications() {
    if (pushState === 'unavailable') return;
    setPushState('registering');
    try {
      if (!Capacitor.isNativePlatform()) throw new Error('Push notifications require the mobile app');
      const permission = await PushNotifications.checkPermissions();
      const result = permission.receive === 'granted' ? permission : await PushNotifications.requestPermissions();
      if (result.receive !== 'granted') {
        setPushState('denied');
        return;
      }
      await PushNotifications.register();
    } catch {
      setPushState('failed');
    }
  }

  async function registerOrder(order: CustomerOrder) {
    setRegisteringOrderId(order.id);
    try {
      await api.registerOrder(order.id);
      setNotice('Pedido movido a Registrados');
      await Promise.all([loadOrders(orderView), loadPipeline()]);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'No se pudo actualizar el pedido'); }
    finally { setRegisteringOrderId(null); }
  }

  async function saveTestMode(event: FormEvent) {
    event.preventDefault();
    if (savingTestMode) return;
    setSavingTestMode(true);
    try {
      setAgentTestMode(await api.saveAgentTestMode(agentTestMode));
      setNotice(agentTestMode.enabled ? 'Modo de prueba activado para el número configurado' : 'Modo de prueba desactivado');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'No se pudo guardar el modo de prueba'); }
    finally { setSavingTestMode(false); }
  }

  if (!ready) return <div className="boot-screen"><div className="brand-mark"><span>dt</span><i /></div><span>Preparando tu bandeja</span></div>;
  if (!user) return <Suspense fallback={<div className="boot-screen">Cargando acceso…</div>}><LoginPage onLogin={(nextUser) => { setUser(nextUser); navigate('/inbox', { replace: true }); }} /></Suspense>;

  return <><main className={`app-shell ${selectedId && workspaceView === 'inbox' ? 'chat-open' : ''} ${workspaceView === 'orders' ? 'orders-open' : ''} ${workspaceView === 'pipeline' ? 'pipeline-open' : ''}`}>
    <ConversationSidebar
      user={user}
      conversations={conversations}
      items={visibleConversations}
      selectedId={selectedId}
      workspaceView={workspaceView}
      search={search}
      filter={filter}
      onSearch={setSearch}
      onFilter={setFilter}
      onNavigate={setWorkspaceView}
      onSelect={(id) => { setSelectedId(id); setMessages([]); setMessageCursor(null); stickToBottomRef.current = true; setError(''); }}
      onRefresh={() => void loadConversations()}
      onAdmin={() => setShowAdmin((value) => !value)}
      onLogout={() => void logout()}
    />

    <section className="chat-panel">
      {workspaceView === 'pipeline' ? <Suspense fallback={<div className="orders-empty">Cargando pipeline…</div>}><PipelinePage items={pipelineCards} loading={pipelineLoading} hasMore={pipelineHasMore} onOpen={openPipelineCard} onMove={movePipeline} onLose={setLostTarget} onDelete={(card) => void deletePipelineOpportunity(card)} /></Suspense> : workspaceView === 'orders' ? <Suspense fallback={<div className="orders-empty">Cargando pedidos…</div>}><OrdersPage view={orderView} orders={orders} loading={loadingOrders} registeringOrderId={registeringOrderId} onViewChange={setOrderView} onRegister={(order) => void registerOrder(order)} /></Suspense> : !selected ? <div className="welcome-panel"><div className="welcome-art"><div className="art-orbit orbit-one"/><div className="art-orbit orbit-two"/><div className="art-center"><span>dt</span><Sparkles size={22}/></div><div className="art-bubble bubble-one">Hola ✨</div><div className="art-bubble bubble-two"><CheckCheck size={15}/> Entregado</div></div><p className="eyebrow">ATENCIÓN CON CARIÑO</p><h2>Tus conversaciones,<br/><em>listas para continuar.</em></h2><p>Selecciona un chat de la bandeja y sigue la conversación desde aquí.</p><div className="welcome-stats"><div><strong>{conversations.length}</strong><span>conversaciones</span></div><i/><div><strong>{conversations.filter((item) => item.unread).length}</strong><span>por atender</span></div></div></div> : <>
        <header className="chat-header">
          <Button variant="ghost" size="icon" className="back-button" aria-label="Volver a la bandeja" onClick={() => setSelectedId(null)}><ChevronLeft size={22}/></Button>
          <div className="avatar avatar-chat">{initials(selected.displayName || selected.peerPhone || selected.peerUserId || 'C')}</div>
          <div className="chat-person"><strong>{selected.displayName || selected.peerPhone || selected.peerUserId || 'Contacto'}</strong><span><i/> WhatsApp · conversación activa</span><small className="pipeline-stage-badge">{stages.find((stage) => stage.id === selected.pipelineStage)?.label ?? 'Nuevo'}</small></div>
          <div className="chat-header-actions"><button className={`agent-pill ${agentState?.status !== 'enabled' ? 'paused' : ''}`} onClick={() => { if (agentState?.status !== 'disabled') void toggleAgent(); }} title={agentState?.status === 'disabled' ? 'Desactivado permanentemente para este contacto' : agentState?.status === 'paused' ? 'Reactivar agente en este chat' : 'Pausar agente en este chat'}><Sparkles size={14}/>{agentState?.status === 'disabled' ? 'IA desactivada' : agentState?.status === 'paused' ? 'Equipo al mando' : 'Agente activo'}</button><div className="menu-wrap"><Button variant="ghost" size="icon" aria-label="Más controles" onClick={() => setMenuOpen((value) => !value)}><MoreHorizontal size={21}/></Button>{menuOpen && <div className="action-menu"><button onClick={openNameEditor}><Pencil size={16}/> Editar nombre</button><button onClick={() => void toggleContactAgent()}><Bot size={16}/>{agentState?.status === 'disabled' ? 'Habilitar IA para este contacto' : 'Desactivar IA permanentemente'}</button><button onClick={() => void resetContext()}><Sparkles size={16}/> Reiniciar contexto</button><button onClick={() => { setMenuOpen(false); setShowAdmin(true); }}><Settings2 size={16}/> Ver ajustes</button></div>}</div></div>
        </header>
        {agentState?.status !== 'enabled' && <div className="takeover-banner"><div className="takeover-icon"><UserRound size={15}/></div><span><strong>{agentState?.status === 'disabled' ? 'Agente desactivado para este contacto.' : 'El equipo tiene el control.'}</strong> {agentState?.status === 'disabled' ? 'El bloqueo se mantiene hasta que lo quites.' : 'El agente no responderá en este chat.'}</span>{agentState?.status === 'paused' && <button onClick={() => void toggleAgent()}>Reactivar agente</button>}</div>}
        <div className="chat-background" ref={messageHistoryRef} onScroll={(event) => { if (event.currentTarget.scrollTop < 90) void loadOlderMessages(); }}><div className="date-chip">HOY</div>{loadingOlderMessages && <div className="loading-history">Cargando mensajes anteriores…</div>}{loadingMessages ? <div className="loading-history">Cargando mensajes…</div> : messages.length === 0 && activities.length === 0 ? <div className="message-empty">Todavía no hay mensajes en esta conversación.</div> : [...messages.map((message) => ({kind:'message' as const, at:message.sentAt ?? message.receivedAt, key:message.wamid, message})), ...activities.map((activity) => ({kind:'activity' as const, at:activity.createdAt, key:`activity-${activity.id}`, activity}))].sort((a,b) => Date.parse(a.at)-Date.parse(b.at)).map((entry) => {
          if (entry.kind === 'activity') return <div key={entry.key} className="pipeline-activity-row"><span>{entry.activity.summary}</span><time>{formatTime(entry.activity.createdAt)}</time></div>;
          const message = entry.message; const outgoing = message.origin !== 'CUSTOMER';
          return <div key={message.wamid} className={`message-line ${outgoing ? 'outgoing' : 'incoming'}`}><div className="message-bubble">{!outgoing && <span className="message-sender">{selected.displayName || selected.peerPhone || 'Cliente'}</span>}{message.type === 'image' || message.type === 'audio' ? <Suspense fallback={<div className="media-loading">Cargando medio…</div>}><ConversationMedia conversationId={selected.id} message={message} onOpenImage={setImagePreviewUrl} /></Suspense> : <p>{messageText(message)}</p>}<div className="message-meta"><time>{formatTime(message.sentAt ?? message.receivedAt)}</time>{outgoing && <CheckCheck size={14} className="message-check"/>}</div></div></div>;
        })}{agentState?.status === 'enabled' && agentState.isResponding && <div className="message-line incoming" role="status" aria-live="polite"><div className="agent-typing-indicator"><span>El agente está respondiendo</span><i><b/><b/><b/></i></div></div>}</div>
        <div className="composer-area"><div className="composer-hint"><span><ShieldCheck size={13}/> Respondes como equipo</span><span>Al enviar, el agente se pausará</span></div><form className="composer" onSubmit={(event) => void sendMessage(event)}><button type="button" className="compose-plus" aria-label="Adjuntar (próximamente)">+</button><input value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Escribe un mensaje…" aria-label="Mensaje"/><div className="compose-tools"><button type="button" aria-label="Ayuda"><CircleHelp size={17}/></button><Button size="icon" className="send-button" disabled={sending || !draft.trim()} aria-label="Enviar"><Send size={17}/></Button></div></form></div>
      </>}
    </section>

    {showAdmin && <AdminDrawer user={user} pushState={pushState} testMode={agentTestMode} savingTestMode={savingTestMode} onTestModeChange={setAgentTestMode} onSaveTestMode={(event) => void saveTestMode(event)} onEnablePush={() => void enablePushNotifications()} onLogout={() => void logout()} onClose={() => setShowAdmin(false)} />}

    {nameEditorOpen && selected && <div className="drawer-backdrop name-editor-backdrop" onClick={() => setNameEditorOpen(false)}><section className="name-dialog" role="dialog" aria-modal="true" aria-labelledby="name-dialog-title" onClick={(event) => event.stopPropagation()}><header><div><span className="eyebrow">CONTACTO</span><h2 id="name-dialog-title">Editar nombre</h2></div><Button variant="ghost" size="icon" onClick={() => setNameEditorOpen(false)} aria-label="Cerrar"><X size={19}/></Button></header><p>El cambio será visible para todos tus administradores.</p><form onSubmit={(event) => void saveContactName(event)}><label>Nombre visible<input autoFocus maxLength={160} value={nameDraft} onChange={(event) => setNameDraft(event.target.value)} placeholder={selected.metaName || selected.peerPhone || selected.peerUserId || 'Nombre del contacto'} /></label><small>{selected.metaName ? `Nombre de WhatsApp: ${selected.metaName}` : 'Meta no envió un nombre de perfil.'} Deja el campo vacío para volver al nombre de WhatsApp o número.</small><div className="name-dialog-actions"><Button variant="ghost" type="button" onClick={() => setNameEditorOpen(false)}>Cancelar</Button><Button disabled={savingName}>{savingName ? 'Guardando…' : 'Guardar nombre'}</Button></div></form></section></div>}

    {imagePreviewUrl && <div className="image-preview-backdrop" role="presentation" onClick={() => setImagePreviewUrl(null)}><section className="image-preview-dialog" role="dialog" aria-modal="true" aria-label="Imagen del mensaje ampliada" onClick={(event) => event.stopPropagation()}><button type="button" className="image-preview-close" onClick={() => setImagePreviewUrl(null)} aria-label="Cerrar imagen"><X size={20}/></button><img src={imagePreviewUrl} alt="Imagen del mensaje ampliada" /></section></div>}

    {(error || notice) && <div className={`toast ${error ? 'toast-error' : ''}`} role="status"><span>{error || notice}</span><button onClick={() => { setError(''); setNotice(''); }} aria-label="Cerrar"><X size={16}/></button></div>}
    {lostTarget && <div className="drawer-backdrop" onClick={() => setLostTarget(null)}><section className="pipeline-reason-dialog" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}><h2>Marcar como perdido</h2><p>Este motivo solo lo verá el equipo.</p><label>Motivo<select value={lostReason} onChange={(event) => setLostReason(event.target.value as PipelineLostReason)}>{lostReasons.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label><footer><Button variant="ghost" onClick={() => setLostTarget(null)}>Cancelar</Button><Button onClick={() => { void movePipeline(lostTarget.id, 'LOST', lostReason); setLostTarget(null); }}>Confirmar</Button></footer></section></div>}
    <MobileNavigation view={workspaceView} email={user.email} onNavigate={(view) => { setSelectedId(null); setWorkspaceView(view); }} onOpenSettings={() => setShowAdmin(true)} />
  </main><Outlet /></>;
}
