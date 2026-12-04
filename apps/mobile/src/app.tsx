import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Capacitor } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import { Bell, Bot, Check, CheckCheck, ChevronLeft, CircleHelp, ClipboardList, Columns3, Headset, Menu, MoreHorizontal, Pencil, Search, Send, Settings2, ShieldCheck, Sparkles, UserRound, X } from 'lucide-react';
import { api, type AgentState, type Conversation, type ConversationActivity, type ConversationMessage, type CustomerOrder, type PipelineCard, type PipelineLostReason, type PipelineStage } from './lib/api';
import { clearSession, readSession, writeSession } from './lib/session';
import { Button } from './components/ui/button';

type StaffUser = { id: string; email: string; role: 'ADMIN' };
type WorkspaceView = 'inbox' | 'orders' | 'pipeline';
type PipelineStatusFilter = 'active' | 'lost' | 'won' | 'all';
type PipelinePeriodFilter = '1' | '7' | '30' | 'all';
const stages: Array<{ id: PipelineStage; label: string }> = [{id:'IN_PROGRESS',label:'En conversación'},{id:'QUOTED',label:'Cotización enviada'},{id:'WAITING_CUSTOMER',label:'Esperando respuesta'},{id:'ORDER_DRAFT',label:'Pedido en borrador'},{id:'WON',label:'Ganado / registrado'},{id:'LOST',label:'Perdido'}];
const activeStages: PipelineStage[] = ['IN_PROGRESS','QUOTED','WAITING_CUSTOMER','ORDER_DRAFT'];
const lostReasons: Array<{id: PipelineLostReason;label:string}> = [{id:'NO_RESPONSE',label:'Dejó de responder'},{id:'PRICE',label:'Precio'},{id:'DATE_UNAVAILABLE',label:'Fecha no disponible'},{id:'BOUGHT_ELSEWHERE',label:'Compró en otro lugar'},{id:'NOT_INTERESTED',label:'Ya no le interesa'},{id:'OTHER',label:'Otro motivo'}];

function orderDate(value: string) {
  return new Date(value).toLocaleString('es-GT', { dateStyle: 'medium', timeStyle: 'short' });
}

function OrdersView({ view, orders, loading, registeringOrderId, onViewChange, onRegister }: {
  view: 'pending' | 'registered';
  orders: CustomerOrder[];
  loading: boolean;
  registeringOrderId: string | null;
  onViewChange: (view: 'pending' | 'registered') => void;
  onRegister: (order: CustomerOrder) => void;
}) {
  return <div className="orders-view">
    <header className="orders-header"><div><span className="eyebrow">GESTIÓN DE PEDIDOS</span><h1>Pedidos</h1><p>Revisa los pedidos preparados por el agente y lleva el control de los registrados.</p></div></header>
    <div className="orders-tabs" role="tablist" aria-label="Estado de pedidos">
      <button className={view === 'pending' ? 'active' : ''} onClick={() => onViewChange('pending')}>Pendientes</button>
      <button className={view === 'registered' ? 'active' : ''} onClick={() => onViewChange('registered')}>Registrados</button>
    </div>
    <div className="orders-list">
      {loading ? <div className="orders-empty">Cargando pedidos…</div> : orders.length === 0
        ? <div className="orders-empty"><ClipboardList size={25}/><strong>{view === 'pending' ? 'No hay pedidos pendientes' : 'Aún no hay pedidos registrados'}</strong><span>Los pedidos nuevos aparecerán aquí.</span></div>
        : orders.map((order) => <article className="order-card" key={order.id}>
          <header><div><span className="order-ref">{order.reference}</span><h2>{order.customerName}</h2><span className="order-phone">{order.peerPhone || 'Sin número de teléfono'}</span></div><span className={`order-status ${view}`}>{view === 'pending' ? 'Pendiente' : 'Registrado'}</span></header>
          <div className="order-summary"><span>{orderDate(order.requestedAt)}</span><span>{order.fulfillment === 'delivery' ? 'Entrega' : 'Recoger en local'}</span></div>
          <ul>{order.items.map((item) => <li key={item.id}><span><b>{item.quantity}×</b> {item.name}</span><strong>Q{item.lineTotal.toFixed(2)}</strong></li>)}</ul>
          {order.deliveryAddress && <p className="order-note"><b>Dirección:</b> {order.deliveryAddress}</p>}
          {order.customerNotes && <p className="order-note"><b>Notas:</b> {order.customerNotes}</p>}
          <footer><span>{order.paymentStatus === 'PENDING' ? 'Pago pendiente' : order.paymentStatus === 'VERIFIED' ? 'Pago verificado' : 'Pago opcional'} · <b>Total Q{order.total.toFixed(2)}</b></span>{view === 'pending' && <button disabled={registeringOrderId === order.id} onClick={() => onRegister(order)}>{registeringOrderId === order.id ? 'Guardando…' : 'Pedido registrado'}</button>}</footer>
        </article>)}
    </div>
  </div>;
}

function messageText(message: ConversationMessage | Conversation['latestMessage']) {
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

function mediaDetails(message: ConversationMessage) {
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

function MediaAttachment({ conversationId, message, onOpenImage }: { conversationId: string; message: ConversationMessage; onOpenImage: (src: string) => void }) {
  const mediaRef = useRef<HTMLDivElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [visible, setVisible] = useState(false);
  const details = mediaDetails(message);

  useEffect(() => {
    if (visible || !mediaRef.current) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setVisible(true);
        observer.disconnect();
      }
    }, { rootMargin: '300px' });
    observer.observe(mediaRef.current);
    return () => observer.disconnect();
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    let active = true;
    let objectUrl: string | undefined;
    setLoading(true);
    setFailed(false);
    setSrc(details.link);
    if (details.link) {
      setLoading(false);
    } else if (!details.id) {
      setLoading(false);
      setFailed(true);
    } else {
      void api.mediaBlob(conversationId, message.wamid)
        .then((blob) => {
          if (!active) return;
          objectUrl = URL.createObjectURL(blob);
          setSrc(objectUrl);
        })
        .catch(() => { if (active) setFailed(true); })
        .finally(() => { if (active) setLoading(false); });
    }
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [conversationId, message.wamid, details.id, details.link, retry, visible]);

  if (!visible || loading) return <div ref={mediaRef} className="media-loading">{visible ? `Cargando ${message.type === 'audio' ? 'audio' : 'imagen'}…` : 'Medio de WhatsApp'}</div>;
  if (failed || !src) return <button className="media-failed" onClick={() => setRetry((count) => count + 1)}>No se pudo cargar · Reintentar</button>;
  if (message.type === 'audio') return <div className="media-audio"><audio controls preload="metadata" src={src}>Tu dispositivo no puede reproducir este audio.</audio></div>;
  return <div className="media-image-wrap"><button type="button" className="media-image-button" onClick={() => onOpenImage(src)} aria-label="Ampliar imagen"><img className="media-image" src={src} alt={details.caption || 'Imagen de WhatsApp'} referrerPolicy="no-referrer" /></button>{details.caption && <p className="media-caption">{details.caption}</p>}</div>;
}

function initials(value: string) {
  const words = value.replace(/\D/g, '') ? [value] : value.trim().split(/\s+/);
  return words.slice(0, 2).map((part) => part[0]?.toUpperCase() ?? '').join('') || 'C';
}

function formatTime(value: string | null) {
  if (!value) return '';
  const date = new Date(value);
  const today = new Date();
  return date.toDateString() === today.toDateString()
    ? date.toLocaleTimeString('es-GT', { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString('es-GT', { day: '2-digit', month: 'short' });
}

function Login({ onLogin }: { onLogin: (user: StaffUser, token: string) => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const session = await api.login(email, password);
      await writeSession(session.token);
      onLogin(session.user, session.token);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'No se pudo iniciar sesión');
    } finally {
      setBusy(false);
    }
  }

  return <main className="login-wrap">
    <div className="login-glow" />
    <section className="login-card">
      <div className="brand-mark large"><span>dt</span><i /></div>
      <p className="eyebrow">DULCE TENTACIÓN · EQUIPO</p>
      <h1>Tu bandeja,<br /><em>en un solo lugar.</em></h1>
      <p className="muted login-copy">Inicia sesión con tu cuenta de administrador para atender conversaciones.</p>
      <form onSubmit={submit} className="login-form">
        <label>Correo electrónico<input autoComplete="username" type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="tu@correo.com" required /></label>
        <label>Contraseña<input autoComplete="current-password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Tu contraseña" required /></label>
        {error && <p className="form-error">{error}</p>}
        <Button disabled={busy} className="login-submit">{busy ? 'Entrando…' : 'Entrar a la bandeja'} <ChevronLeft className="arrow-forward" size={17} /></Button>
      </form>
      <div className="secure-note"><ShieldCheck size={15} /> Acceso privado para administradores</div>
    </section>
    <span className="login-footer">CUSTOMER MESSAGING · ADMIN</span>
  </main>;
}

export function App() {
  const [workspaceView, setWorkspaceView] = useState<WorkspaceView>('inbox');
  const [user, setUser] = useState<StaffUser | null>(null);
  const [ready, setReady] = useState(false);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ConversationMessage[]>([]);
  const [activities, setActivities] = useState<ConversationActivity[]>([]);
  const [pipelineCards, setPipelineCards] = useState<PipelineCard[]>([]);
  const [pipelineLoading, setPipelineLoading] = useState(false);
  const [pipelineHasMore, setPipelineHasMore] = useState(false);
  const [pipelineStatusFilter, setPipelineStatusFilter] = useState<PipelineStatusFilter>('active');
  const [pipelinePeriodFilter, setPipelinePeriodFilter] = useState<PipelinePeriodFilter>('7');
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
  const [pushState, setPushState] = useState<'unavailable' | 'inactive' | 'registering' | 'enabled' | 'denied' | 'failed'>('inactive');
  const lastReadWamid = useRef(new Map<string, string>());
  const pushToken = useRef<string | null>(null);
  const messageHistoryRef = useRef<HTMLDivElement>(null);
  const stickToBottomRef = useRef(true);
  const preserveScrollRef = useRef<{ height: number; top: number } | null>(null);

  useEffect(() => {
    if (!imagePreviewUrl) return;
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setImagePreviewUrl(null); };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [imagePreviewUrl]);

  const selected = conversations.find((item) => item.id === selectedId) ?? null;
  const pipelineCutoff = pipelinePeriodFilter === 'all' ? 0 : Date.now() - Number(pipelinePeriodFilter) * 24 * 60 * 60 * 1000;
  const visiblePipelineCards = pipelineCards.filter((item) => {
    if (item.stage === 'NEW') return false;
    if (pipelineStatusFilter === 'active' && !activeStages.includes(item.stage)) return false;
    if (pipelineStatusFilter === 'lost' && item.stage !== 'LOST') return false;
    if (pipelineStatusFilter === 'won' && item.stage !== 'WON') return false;
    return pipelineCutoff === 0 || Date.parse(item.updatedAt) >= pipelineCutoff;
  }).sort((a, b) => Date.parse(b.lastActivityAt) - Date.parse(a.lastActivityAt));
  const visiblePipelineStages = pipelineStatusFilter === 'active' ? stages.filter((stage) => activeStages.includes(stage.id))
    : pipelineStatusFilter === 'lost' ? stages.filter((stage) => stage.id === 'LOST')
      : pipelineStatusFilter === 'won' ? stages.filter((stage) => stage.id === 'WON') : stages;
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
  if (!user) return <Login onLogin={(nextUser) => setUser(nextUser)} />;

  return <main className={`app-shell ${selectedId && workspaceView === 'inbox' ? 'chat-open' : ''} ${workspaceView === 'orders' ? 'orders-open' : ''} ${workspaceView === 'pipeline' ? 'pipeline-open' : ''}`}>
    <aside className="sidebar">
      <header className="sidebar-head">
        <div className="brand-lockup"><div className="brand-mark"><span>dt</span><i /></div><div><strong>dulce<span>·</span>CRM</strong><small>Customer Messaging</small></div></div>
        <Button variant="ghost" size="icon" aria-label="Administración" onClick={() => setShowAdmin((value) => !value)}><Settings2 size={19} /></Button>
      </header>
      <div className="inbox-title"><div className="inbox-title-main"><span className="support-icon"><Headset size={17} strokeWidth={1.8}/></span><div><span className="eyebrow">TU EQUIPO</span><h1>Bandeja</h1></div></div><div className="online-badge"><i /> En línea</div></div>
      <div className="workspace-switch"><button className={workspaceView === 'inbox' ? 'active' : ''} onClick={() => setWorkspaceView('inbox')}><Menu size={15}/> Bandeja</button><button className={workspaceView === 'orders' ? 'active' : ''} onClick={() => { setSelectedId(null); setWorkspaceView('orders'); }}><ClipboardList size={15}/> Pedidos</button><button className={workspaceView === 'pipeline' ? 'active' : ''} onClick={() => { setSelectedId(null); setWorkspaceView('pipeline'); }}><Columns3 size={15}/> Pipeline</button></div>
      <div className="search-box"><Search size={17} /><input placeholder="Buscar conversaciones" value={search} onChange={(event) => setSearch(event.target.value)} /><kbd>⌘ K</kbd></div>
      <div className="filter-tabs" role="tablist" aria-label="Filtro de conversación">
        <button className={filter === 'all' ? 'active' : ''} onClick={() => setFilter('all')}>Todos <b>{conversations.length}</b></button>
        <button className={filter === 'agent' ? 'active' : ''} onClick={() => setFilter('agent')}>Agente</button>
        <button className={filter === 'human' ? 'active' : ''} onClick={() => setFilter('human')}>Equipo</button>
      </div>
      <div className="list-heading"><span>RECIENTES</span><button onClick={() => void loadConversations()} title="Actualizar"><MoreHorizontal size={18} /></button></div>
      <div className="conversation-list">
        {visibleConversations.length === 0 ? <div className="empty-list"><div className="empty-icon"><Search size={20} /></div><strong>{search ? 'Sin resultados' : 'Tu bandeja está tranquila'}</strong><span>{search ? 'Prueba con otro nombre o mensaje.' : 'Cuando llegue un mensaje nuevo, aparecerá aquí.'}</span></div> : visibleConversations.map((item, index) => {
          const name = item.displayName || item.peerPhone || item.peerUserId || 'Contacto';
          const active = selectedId === item.id;
          return <button key={item.id} className={`conversation-row ${active ? 'selected' : ''}`} onClick={() => { setSelectedId(item.id); setMessages([]); setMessageCursor(null); stickToBottomRef.current = true; setError(''); }}>
            <div className={`avatar avatar-${index % 5}`}>{initials(name)}<i className="avatar-presence" /></div>
            <div className="row-content"><div className="row-title"><strong>{name}</strong><time>{formatTime(item.latestMessage.sentAt ?? item.latestMessage.receivedAt)}</time></div><div className="row-preview"><span>{messageText(item.latestMessage)}</span>{item.unread && <i className="unread-dot" />}</div><div className="row-meta"><span className={`origin-tag ${item.agentStatus?.status === 'enabled' ? 'incoming' : ''}`}>{item.agentStatus?.status === 'disabled' ? 'IA DESACTIVADA' : item.agentStatus?.status === 'paused' ? 'EQUIPO' : 'AGENTE'}</span><span>{item.latestMessage.type}</span></div></div>
          </button>;
        })}
      </div>
      <footer className="sidebar-foot"><div className="user-avatar">{initials(user.email)}</div><div className="user-details"><strong>{user.email.split('@')[0]}</strong><span>Administrador</span></div><Button variant="ghost" size="icon" aria-label="Cerrar sesión" onClick={() => void logout()}><Menu size={18} /></Button></footer>
    </aside>

    <section className="chat-panel">
      {workspaceView === 'pipeline' ? <section className="pipeline-view"><header className="orders-header"><div><span className="eyebrow">SEGUIMIENTO COMERCIAL</span><h1>Pipeline</h1><p>Oportunidades que ya están en atención.</p></div></header><div className="pipeline-toolbar-mobile"><div className="pipeline-view-tabs" role="tablist" aria-label="Tipo de oportunidades">{([['active','Activas'],['lost','Perdidas'],['won','Ganadas'],['all','Todas']] as const).map(([key,label]) => <button key={key} className={pipelineStatusFilter === key ? 'active' : ''} onClick={() => setPipelineStatusFilter(key)}>{label}</button>)}</div><label>Actividad<select value={pipelinePeriodFilter} onChange={(event) => setPipelinePeriodFilter(event.target.value as PipelinePeriodFilter)}><option value="1">Hoy</option><option value="7">7 días</option><option value="30">30 días</option><option value="all">Todo</option></select></label></div>{pipelineHasMore && <p className="pipeline-limit-note">Mostrando hasta 500 conversaciones recientes.</p>}{pipelineLoading ? <div className="orders-empty">Cargando pipeline…</div> : <div className="pipeline-mobile-columns">{visiblePipelineStages.map((stage) => { const cards = visiblePipelineCards.filter((item) => item.stage === stage.id); return <section className="pipeline-mobile-column" key={stage.id}><header><b>{stage.label}</b><span>{cards.length}</span></header>{cards.map((card) => <article className="pipeline-mobile-card" key={card.id}><button onClick={() => openPipelineCard(card)}><b>{card.displayName}</b><span>{card.peerPhone || card.peerUserId || 'WhatsApp'}</span><small>{messageText(card.latestMessage)}</small></button>{card.stage === 'LOST' && card.lostReason && <small className="pipeline-lost-reason">{lostReasons.find((reason) => reason.id === card.lostReason)?.label}</small>}<select value={card.stage} aria-label={`Etapa de ${card.displayName}`} onChange={(event) => { const next = event.target.value as PipelineStage; if (next === 'LOST') setLostTarget(card); else void movePipeline(card.id, next); }}>{stages.filter((item) => item.id !== 'LOST' || card.stage === 'LOST').map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></article>)}{cards.length === 0 && <small>Sin oportunidades</small>}</section>; })}</div>}</section> : workspaceView === 'orders' ? <OrdersView view={orderView} orders={orders} loading={loadingOrders} registeringOrderId={registeringOrderId} onViewChange={(view) => setOrderView(view)} onRegister={(order) => void registerOrder(order)} /> : !selected ? <div className="welcome-panel"><div className="welcome-art"><div className="art-orbit orbit-one"/><div className="art-orbit orbit-two"/><div className="art-center"><span>dt</span><Sparkles size={22}/></div><div className="art-bubble bubble-one">Hola ✨</div><div className="art-bubble bubble-two"><CheckCheck size={15}/> Entregado</div></div><p className="eyebrow">ATENCIÓN CON CARIÑO</p><h2>Tus conversaciones,<br/><em>listas para continuar.</em></h2><p>Selecciona un chat de la bandeja y sigue la conversación desde aquí.</p><div className="welcome-stats"><div><strong>{conversations.length}</strong><span>conversaciones</span></div><i/><div><strong>{conversations.filter((item) => item.unread).length}</strong><span>por atender</span></div></div></div> : <>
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
          return <div key={message.wamid} className={`message-line ${outgoing ? 'outgoing' : 'incoming'}`}><div className="message-bubble">{!outgoing && <span className="message-sender">{selected.displayName || selected.peerPhone || 'Cliente'}</span>}{message.type === 'image' || message.type === 'audio' ? <MediaAttachment conversationId={selected.id} message={message} onOpenImage={setImagePreviewUrl} /> : <p>{messageText(message)}</p>}<div className="message-meta"><time>{formatTime(message.sentAt ?? message.receivedAt)}</time>{outgoing && <CheckCheck size={14} className="message-check"/>}</div></div></div>;
        })}{agentState?.status === 'enabled' && agentState.isResponding && <div className="message-line incoming" role="status" aria-live="polite"><div className="agent-typing-indicator"><span>El agente está respondiendo</span><i><b/><b/><b/></i></div></div>}</div>
        <div className="composer-area"><div className="composer-hint"><span><ShieldCheck size={13}/> Respondes como equipo</span><span>Al enviar, el agente se pausará</span></div><form className="composer" onSubmit={(event) => void sendMessage(event)}><button type="button" className="compose-plus" aria-label="Adjuntar (próximamente)">+</button><input value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Escribe un mensaje…" aria-label="Mensaje"/><div className="compose-tools"><button type="button" aria-label="Ayuda"><CircleHelp size={17}/></button><Button size="icon" className="send-button" disabled={sending || !draft.trim()} aria-label="Enviar"><Send size={17}/></Button></div></form></div>
      </>}
    </section>

    {showAdmin && <div className="drawer-backdrop" onClick={() => setShowAdmin(false)}><aside className="admin-drawer" onClick={(event) => event.stopPropagation()}><header><div><span className="eyebrow">ESPACIO DE TRABAJO</span><h2>Administración</h2></div><Button variant="ghost" size="icon" onClick={() => setShowAdmin(false)} aria-label="Cerrar"><X size={19}/></Button></header><div className="admin-user"><div className="user-avatar large-user">{initials(user.email)}</div><div><strong>{user.email}</strong><span>Administrador</span></div></div><div className="setting-card"><div className="setting-icon"><ShieldCheck size={18}/></div><div><strong>Cuenta protegida</strong><span>Sesión individual de administrador</span></div><Check size={16}/></div><div className="setting-card"><div className="setting-icon violet"><Bell size={18}/></div><div><strong>Notificaciones push</strong><span>{pushState === 'enabled' ? 'Notificaciones activadas en este dispositivo' : pushState === 'unavailable' ? 'Disponible en la app Android' : pushState === 'denied' ? 'Permiso denegado en los ajustes del dispositivo' : pushState === 'failed' ? 'No se pudo activar. Revisa la configuración de Firebase.' : 'Recibe avisos de nuevos mensajes en este dispositivo.'}</span></div>{pushState === 'enabled' ? <Check size={16}/> : <button className="push-enable" onClick={() => void enablePushNotifications()} disabled={pushState === 'unavailable' || pushState === 'registering'}>{pushState === 'registering' ? 'Activando…' : pushState === 'unavailable' ? 'Android' : 'Activar'}</button>}</div><form className="test-mode-card" onSubmit={(event) => void saveTestMode(event)}><div className="test-mode-heading"><div><strong>Modo de prueba</strong><span>Limita las respuestas automáticas a un número.</span></div><button type="button" className={`test-mode-switch ${agentTestMode.enabled ? 'on' : ''}`} role="switch" aria-checked={agentTestMode.enabled} onClick={() => setAgentTestMode({ ...agentTestMode, enabled: !agentTestMode.enabled })}><i/></button></div><label>Número permitido<input type="tel" inputMode="tel" autoComplete="tel" maxLength={32} value={agentTestMode.phoneNumber} onChange={(event) => setAgentTestMode({ ...agentTestMode, phoneNumber: event.target.value })} placeholder="+502 1234 5678"/><small>Incluye el código de país. Otros mensajes se guardan y el agente los omite.</small></label><Button disabled={savingTestMode}>{savingTestMode ? 'Guardando…' : 'Guardar modo de prueba'}</Button></form><div className="drawer-divider"/><button className="drawer-logout" onClick={() => void logout()}><UserRound size={17}/> Cerrar sesión</button><p className="drawer-version">CUSTOMER MESSAGING <span>·</span> ADMIN</p></aside></div>}

    {nameEditorOpen && selected && <div className="drawer-backdrop name-editor-backdrop" onClick={() => setNameEditorOpen(false)}><section className="name-dialog" role="dialog" aria-modal="true" aria-labelledby="name-dialog-title" onClick={(event) => event.stopPropagation()}><header><div><span className="eyebrow">CONTACTO</span><h2 id="name-dialog-title">Editar nombre</h2></div><Button variant="ghost" size="icon" onClick={() => setNameEditorOpen(false)} aria-label="Cerrar"><X size={19}/></Button></header><p>El cambio será visible para todos tus administradores.</p><form onSubmit={(event) => void saveContactName(event)}><label>Nombre visible<input autoFocus maxLength={160} value={nameDraft} onChange={(event) => setNameDraft(event.target.value)} placeholder={selected.metaName || selected.peerPhone || selected.peerUserId || 'Nombre del contacto'} /></label><small>{selected.metaName ? `Nombre de WhatsApp: ${selected.metaName}` : 'Meta no envió un nombre de perfil.'} Deja el campo vacío para volver al nombre de WhatsApp o número.</small><div className="name-dialog-actions"><Button variant="ghost" type="button" onClick={() => setNameEditorOpen(false)}>Cancelar</Button><Button disabled={savingName}>{savingName ? 'Guardando…' : 'Guardar nombre'}</Button></div></form></section></div>}

    {imagePreviewUrl && <div className="image-preview-backdrop" role="presentation" onClick={() => setImagePreviewUrl(null)}><section className="image-preview-dialog" role="dialog" aria-modal="true" aria-label="Imagen del mensaje ampliada" onClick={(event) => event.stopPropagation()}><button type="button" className="image-preview-close" onClick={() => setImagePreviewUrl(null)} aria-label="Cerrar imagen"><X size={20}/></button><img src={imagePreviewUrl} alt="Imagen del mensaje ampliada" /></section></div>}

    {(error || notice) && <div className={`toast ${error ? 'toast-error' : ''}`} role="status"><span>{error || notice}</span><button onClick={() => { setError(''); setNotice(''); }} aria-label="Cerrar"><X size={16}/></button></div>}
    {lostTarget && <div className="drawer-backdrop" onClick={() => setLostTarget(null)}><section className="pipeline-reason-dialog" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}><h2>Marcar como perdido</h2><p>Este motivo solo lo verá el equipo.</p><label>Motivo<select value={lostReason} onChange={(event) => setLostReason(event.target.value as PipelineLostReason)}>{lostReasons.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label><footer><Button variant="ghost" onClick={() => setLostTarget(null)}>Cancelar</Button><Button onClick={() => { void movePipeline(lostTarget.id, 'LOST', lostReason); setLostTarget(null); }}>Confirmar</Button></footer></section></div>}
    <nav className="mobile-nav"><button className={workspaceView === 'inbox' ? 'active' : ''} onClick={() => { setSelectedId(null); setWorkspaceView('inbox'); }}><Menu size={18}/>Bandeja</button><button className={workspaceView === 'orders' ? 'active' : ''} onClick={() => { setSelectedId(null); setWorkspaceView('orders'); }}><ClipboardList size={18}/>Pedidos</button><button className={workspaceView === 'pipeline' ? 'active' : ''} onClick={() => { setSelectedId(null); setWorkspaceView('pipeline'); }}><Columns3 size={18}/>Pipeline</button><button onClick={() => setShowAdmin(true)}><Settings2 size={18}/>Ajustes</button><div className="mobile-user">{initials(user.email)}</div></nav>
  </main>;
}
