import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Activity, ArrowLeft, BookOpen, Bot, Check, CheckCheck, ChevronRight,
  ClipboardList, Clock3, Columns3, FileText, Image as ImageIcon, Inbox, LogOut, MessageCircle,
  MessageSquare, MoreHorizontal, Package, Pencil, Phone, Plus, RotateCcw, Search, Send, Settings2, ShieldCheck, Sparkles,
  UserRound, Users, WandSparkles, X,
} from 'lucide-react';
import {
  api, clearSession, readSession, storeSession, type AdminAssistantMessage, type AgentConfiguration, type AgentConfigurationInput, type AgentConfigurationRevision, type AgentMenuProduct, type AgentCustomTool, type AgentToolParameter, type MetaCatalogProduct,
  type AgentState, type AgentTraceEvent, type Conversation, type ConversationActivity, type ConversationMessage, type CustomerOrder, type PipelineCard, type PipelineLostReason, type PipelineStage,
} from './lib/api';

type AdminUser = { id: string; email: string; role: 'ADMIN' };
type Page = 'inbox' | 'contacts' | 'orders' | 'pipeline' | 'menu' | 'agent' | 'settings';
type OrderView = 'pending' | 'registered';

type PipelineStatusFilter = 'active' | 'lost' | 'won' | 'all';
type PipelinePeriodFilter = '1' | '7' | '30' | 'all';
const pipelineStages: Array<{ id: PipelineStage; label: string }> = [
  { id: 'IN_PROGRESS', label: 'En conversación' },
  { id: 'QUOTED', label: 'Cotización enviada' },
  { id: 'WAITING_CUSTOMER', label: 'Esperando respuesta' },
  { id: 'ORDER_DRAFT', label: 'Pedido en borrador' },
  { id: 'WON', label: 'Ganado / registrado' },
  { id: 'LOST', label: 'Perdido' },
];
const pipelineLostReasons: Array<{ id: PipelineLostReason; label: string }> = [
  { id: 'NO_RESPONSE', label: 'Dejó de responder' }, { id: 'PRICE', label: 'Precio' },
  { id: 'DATE_UNAVAILABLE', label: 'Fecha no disponible' }, { id: 'BOUGHT_ELSEWHERE', label: 'Compró en otro lugar' },
  { id: 'NOT_INTERESTED', label: 'Ya no le interesa' }, { id: 'OTHER', label: 'Otro motivo' },
];
const activePipelineStages: PipelineStage[] = ['IN_PROGRESS', 'QUOTED', 'WAITING_CUSTOMER', 'ORDER_DRAFT'];

function PipelineBoard({ items, loading, onOpen, onMove, onLose, hasMore }: {
  items: PipelineCard[];
  loading: boolean;
  onOpen: (item: PipelineCard) => void;
  onMove: (id: string, stage: PipelineStage) => void;
  onLose: (item: PipelineCard) => void;
  hasMore: boolean;
}) {
  const [statusFilter, setStatusFilter] = useState<PipelineStatusFilter>('active');
  const [periodFilter, setPeriodFilter] = useState<PipelinePeriodFilter>('7');
  const cutoff = periodFilter === 'all' ? 0 : Date.now() - Number(periodFilter) * 24 * 60 * 60 * 1000;
  const filteredItems = items.filter((item) => {
    if (item.stage === 'NEW') return false;
    if (statusFilter === 'active' && !activePipelineStages.includes(item.stage)) return false;
    if (statusFilter === 'lost' && item.stage !== 'LOST') return false;
    if (statusFilter === 'won' && item.stage !== 'WON') return false;
    return cutoff === 0 || Date.parse(item.lastActivityAt) >= cutoff;
  }).sort((a, b) => Date.parse(b.lastActivityAt) - Date.parse(a.lastActivityAt));
  const visibleStages = statusFilter === 'active'
    ? pipelineStages.filter((stage) => activePipelineStages.includes(stage.id))
    : statusFilter === 'lost' ? pipelineStages.filter((stage) => stage.id === 'LOST')
      : statusFilter === 'won' ? pipelineStages.filter((stage) => stage.id === 'WON') : pipelineStages;
  return <section className="page-workspace pipeline-page">
    <header className="page-heading"><div><span className="eyebrow">SEGUIMIENTO COMERCIAL</span><h1>Pipeline</h1><p>Oportunidades en las que el agente o el equipo ya están trabajando.</p></div><div className="page-count"><Columns3 size={17} />{filteredItems.length} oportunidades</div></header>
    <div className="pipeline-toolbar"><div className="pipeline-view-tabs" role="tablist" aria-label="Tipo de oportunidades">{([['active','Activas'],['lost','Perdidas'],['won','Ganadas'],['all','Todas']] as const).map(([key,label]) => <button key={key} className={statusFilter === key ? 'active' : ''} onClick={() => setStatusFilter(key)}>{label}</button>)}</div><label>Actividad<select value={periodFilter} onChange={(event) => setPeriodFilter(event.target.value as PipelinePeriodFilter)}><option value="1">Hoy</option><option value="7">Últimos 7 días</option><option value="30">Últimos 30 días</option><option value="all">Todo el historial</option></select></label></div>
    {hasMore && <p className="pipeline-limit-note">Se muestran las 500 conversaciones más recientes. Usa el período para acotar la vista.</p>}
    {loading ? <div className="page-loading">Cargando pipeline…</div> : <div className="pipeline-columns">{visibleStages.map((stage) => {
      const cards = filteredItems.filter((item) => item.stage === stage.id);
      return <section className="pipeline-column" key={stage.id}><header><h2>{stage.label}</h2><span>{cards.length}</span></header><div className="pipeline-cards">{cards.map((item) => <article className="pipeline-card" key={item.id}><button className="pipeline-card-main" onClick={() => onOpen(item)}><b>{item.displayName}</b><span>{item.peerPhone || item.peerUserId || 'WhatsApp'}</span><small>{messageText(item.latestMessage)} · {timeLabel(item.latestMessage.sentAt ?? item.latestMessage.receivedAt)}</small></button>{item.stage === 'LOST' && item.lostReason && <span className="pipeline-lost-reason">{pipelineLostReasons.find((reason) => reason.id === item.lostReason)?.label ?? 'Otro motivo'}</span>}<div className="pipeline-card-actions"><select value={item.stage} aria-label={`Etapa de ${item.displayName}`} onChange={(event) => { const next = event.target.value as PipelineStage; if (next === 'LOST') onLose(item); else onMove(item.id, next); }}>{pipelineStages.filter((option) => option.id !== 'LOST').map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}{item.stage === 'LOST' && <option value="LOST">Perdido</option>}</select>{item.stage !== 'LOST' && item.stage !== 'WON' && <button onClick={() => onLose(item)}>Marcar perdido</button>}</div></article>)}</div>{cards.length === 0 && <p className="pipeline-column-empty">Sin oportunidades</p>}</section>;
    })}</div>}
  </section>;
}

function InternalActivity({ activity }: { activity: ConversationActivity }) {
  return <div className="pipeline-activity-row"><span>{activity.summary}</span><time>{timeLabel(activity.createdAt)}</time></div>;
}

function initials(value: string) {
  return value.trim().split(/[\s@]+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? '').join('') || 'C';
}

function agentTestStorageKey(userId: string) { return `crm-agent-test:${userId}`; }

function timeLabel(value: string | null) {
  if (!value) return '';
  const date = new Date(value);
  return date.toDateString() === new Date().toDateString()
    ? date.toLocaleTimeString('es-GT', { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString('es-GT', { day: '2-digit', month: 'short' });
}

function messageText(message: ConversationMessage | Conversation['latestMessage']) {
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

function Login({ onLogin }: { onLogin: (user: AdminUser, token: string) => void }) {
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
      storeSession(session.token);
      onLogin(session.user, session.token);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'No se pudo iniciar sesión');
    } finally { setBusy(false); }
  }

  return <main className="login-page"><section className="login-card">
    <div className="brand-symbol">dt<span /></div><p className="overline">DULCE TENTACIÓN · CRM</p>
    <h1>Tu negocio,<br /><em>en perspectiva.</em></h1>
    <p className="login-copy">Ingresa con tu cuenta de administrador para abrir el panel.</p>
    <form onSubmit={(event) => void submit(event)}>
      <label>Correo electrónico<input autoComplete="username" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></label>
      <label>Contraseña<input autoComplete="current-password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} required /></label>
      {error && <p className="inline-error">{error}</p>}
      <button className="primary-button full" disabled={busy}>{busy ? 'Entrando…' : 'Entrar al panel'}<ChevronRight size={17} /></button>
    </form>
    <p className="secure-caption"><ShieldCheck size={14} /> Acceso privado para administradores</p>
  </section></main>;
}

function Media({ conversationId, message, onOpenImage, onImageLoad }: { conversationId: string; message: ConversationMessage; onOpenImage: (url: string) => void; onImageLoad: () => void }) {
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    let objectUrl = '';
    const media = message.payload[message.type];
    const publicLink = typeof media === 'object' && media !== null && !Array.isArray(media)
      ? (media as Record<string, unknown>).link
      : undefined;
    if (typeof publicLink === 'string' && publicLink.startsWith('https://')) {
      setUrl(publicLink);
      setFailed(false);
      return () => { active = false; };
    }
    void api.mediaBlob(conversationId, message.wamid).then((blob) => {
      objectUrl = URL.createObjectURL(blob);
      if (active) setUrl(objectUrl);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [conversationId, message.wamid]);
  if (failed) return <div className="media-fallback">No se pudo cargar el archivo</div>;
  if (!url) return <div className="media-fallback">Cargando medio…</div>;
  if (message.type === 'audio') return <audio className="audio-player" controls preload="metadata" src={url} />;
  if (message.type === 'image') return <button className="image-preview-button" type="button" onClick={() => onOpenImage(url)} aria-label="Ver imagen en grande"><img className="message-image" src={url} alt="Imagen enviada por WhatsApp" onLoad={onImageLoad} /></button>;
  return <a className="file-link" href={url} target="_blank" rel="noreferrer"><FileText size={16} /> Abrir archivo</a>;
}

function EmptyState({ icon: Icon, title, detail }: { icon: typeof Inbox; title: string; detail: string }) {
  return <div className="empty-state"><div className="empty-mark"><Icon size={21} /></div><strong>{title}</strong><span>{detail}</span></div>;
}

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

function MenuProductDrawer({ product, categories, onSave, onDelete, onClose, onUpload }: {
  product: AgentMenuProduct;
  categories: string[];
  onSave: (product: AgentMenuProduct, originalCode: string) => void;
  onDelete: (code: string) => void;
  onClose: () => void;
  onUpload: (file: File) => Promise<string>;
}) {
  const [draft, setDraft] = useState(product);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [mediaError, setMediaError] = useState('');
  const [metaProducts, setMetaProducts] = useState<MetaCatalogProduct[]>([]);
  const [metaLoading, setMetaLoading] = useState(false);
  const [metaError, setMetaError] = useState('');
  const isNew = !product.code;
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [onClose]);
  useEffect(() => {
    let active = true;
    setMetaLoading(true);
    api.metaCatalogProducts().then((result) => { if (active) setMetaProducts(result.products); })
      .catch((reason) => { if (active) setMetaError(reason instanceof Error ? reason.message : 'No se pudo cargar el catálogo de Meta.'); })
      .finally(() => { if (active) setMetaLoading(false); });
    return () => { active = false; };
  }, []);
  async function uploadMedia(files: FileList | null) {
    if (!files?.length || uploadingMedia) return;
    setUploadingMedia(true);
    setMediaError('');
    const urls = [...(draft.mediaUrls ?? [])];
    try {
      for (const file of Array.from(files)) {
        if (urls.length >= 8) { setMediaError('Cada producto admite hasta 8 imágenes.'); break; }
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) { setMediaError('Usa archivos JPG, PNG o WebP.'); continue; }
        urls.push(await onUpload(file));
      }
      setDraft((current) => ({ ...current, mediaUrls: urls }));
    } catch (reason) {
      setMediaError(reason instanceof Error ? reason.message : 'No se pudo subir la imagen.');
    } finally { setUploadingMedia(false); }
  }
  return <div className="drawer-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <aside className="product-drawer" role="dialog" aria-modal="true" aria-labelledby="product-drawer-title">
      <header><div><span className="eyebrow">{isNew ? 'NUEVO PRODUCTO' : 'EDITAR PRODUCTO'}</span><h2 id="product-drawer-title">{isNew ? 'Agregar producto' : draft.name}</h2></div><button type="button" className="icon-button" onClick={onClose} aria-label="Cerrar"><X size={18} /></button></header>
      <div className="drawer-fields">
        <label className="field-label">Nombre<input maxLength={160} value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} autoFocus /></label>
        <label className="field-label">Código del producto<input maxLength={64} value={draft.code} onChange={(event) => setDraft({ ...draft, code: event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_').replace(/_+/g, '_').slice(0, 64) })} placeholder="pastel_chocolate_8_porciones" /><small>Identificador único para el agente y los pedidos. Si lo cambias, los nuevos pedidos usarán el nuevo código.</small></label>
        <label className="field-label">Categoría<select value={draft.category} onChange={(event) => setDraft({ ...draft, category: event.target.value })}>{categories.map((category) => <option key={category}>{category}</option>)}</select></label>
        <label className="field-label">Precio base<input type="number" min="0" max="1000000" step="1" value={draft.price} onChange={(event) => setDraft({ ...draft, price: Number(event.target.value) })} /><small>En quetzales. Los extras de pastel se aplican aparte.</small></label>
        <label className="field-label">Producto en Meta<select value={draft.metaProductRetailerId ?? ''} onChange={(event) => setDraft({ ...draft, metaProductRetailerId: event.target.value || null })}><option value="">Sin vincular</option>{metaProducts.map((item) => <option key={item.retailer_id} value={item.retailer_id}>{item.name} · {item.retailer_id}{item.price ? ` · ${item.price} ${item.currency ?? ''}` : ''}</option>)}</select><small>{metaLoading ? 'Cargando productos del catálogo…' : metaError ? `${metaError} Verifica META_CATALOG_ID y permisos en el servidor.` : 'Vincula el artículo de Meta que corresponde a este producto. La sincronización del catálogo sigue siendo manual. La tarjeta de WhatsApp muestra el precio e imagen guardados en Meta; verifica que coincidan.'}</small>{draft.metaProductRetailerId && !metaProducts.some((item) => item.retailer_id === draft.metaProductRetailerId) && <small>El vínculo guardado no aparece en la lista actual de Meta.</small>}</label>
        <label className="field-label">Tipo<select value={draft.kind} onChange={(event) => setDraft({ ...draft, kind: event.target.value as AgentMenuProduct['kind'] })}><option value="regular">Producto</option><option value="instant">Preparación inmediata</option><option value="cake">Pastel</option></select></label>
        <div className="product-media-field"><div><b>Fotos del producto</b><small>Se enviará la primera foto cuando el cliente pida verla.</small></div><div className="product-media-grid">{(draft.mediaUrls ?? []).map((url, index) => <div className="product-media-thumb" key={url}><img src={url} alt={`Foto ${index + 1} de ${draft.name || 'producto'}`} /><button type="button" onClick={() => setDraft({ ...draft, mediaUrls: (draft.mediaUrls ?? []).filter((_, itemIndex) => itemIndex !== index) })} aria-label={`Quitar foto ${index + 1}`}><X size={13}/></button></div>)}<label className={`product-media-add ${uploadingMedia ? 'uploading' : ''}`}><input type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={uploadingMedia || (draft.mediaUrls ?? []).length >= 8} onChange={(event) => { void uploadMedia(event.currentTarget.files); event.currentTarget.value = ''; }} /><ImageIcon size={19}/><span>{uploadingMedia ? 'Subiendo…' : 'Agregar foto'}</span></label></div>{mediaError && <small className="product-media-error">{mediaError}</small>}</div>
        {draft.kind === 'cake' && <label className="drawer-check"><input type="checkbox" checked={draft.chocolateBreadAllowed} onChange={(event) => setDraft({ ...draft, chocolateBreadAllowed: event.target.checked })} /> Permitir pan de chocolate</label>}
        <label className="drawer-check"><input type="checkbox" checked={draft.enabled} onChange={(event) => setDraft({ ...draft, enabled: event.target.checked })} /> Disponible para el agente</label>
      </div>
      <footer>{!isNew && <button type="button" className="drawer-delete" onClick={() => onDelete(product.code)}>Eliminar producto</button>}<button type="button" className="secondary-button" onClick={onClose}>Cancelar</button><button type="button" className="primary-button" onClick={() => onSave(draft, product.code)}>Guardar producto</button></footer>
    </aside>
  </div>;
}

function CustomToolEditor({ tool, onSave, onDelete, onClose }: {
  tool: AgentCustomTool;
  onSave: (tool: AgentCustomTool) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(tool);
  const httpAction = draft.action.type === 'http_request' ? draft.action : null;
  const imageAction = draft.action.type === 'send_image' || draft.action.type === 'send_message_with_image' ? draft.action : null;
  const updateHttpAction = (patch: Partial<Extract<AgentCustomTool['action'], { type: 'http_request' }>>) => setDraft((current) => current.action.type === 'http_request' ? { ...current, action: { ...current.action, ...patch } } : current);
  const updateParameter = (index: number, patch: Partial<AgentToolParameter>) => setDraft((current) => ({ ...current, parameters: current.parameters.map((parameter, i) => i === index ? { ...parameter, ...patch } : parameter) }));
  const setActionType = (type: AgentCustomTool['action']['type']) => setDraft((current) => {
    if (type === 'send_message') return { ...current, action: { type, textTemplate: current.action.type === type ? current.action.textTemplate : '' } };
    if (type === 'send_image') return { ...current, action: { type, imageUrlTemplate: current.action.type === type ? current.action.imageUrlTemplate : '' } };
    if (type === 'send_message_with_image') return { ...current, action: { type, imageUrlTemplate: current.action.type === type ? current.action.imageUrlTemplate : '', captionTemplate: current.action.type === type ? current.action.captionTemplate : '' } };
    return { ...current, action: current.action.type === type ? current.action : { type, method: 'POST', url: '', headers: [], bodyTemplate: '{\n  "example": {{parameter}}\n}' } };
  });
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [onClose]);
  return <div className="drawer-backdrop tool-editor-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><aside className="product-drawer tool-editor-drawer" role="dialog" aria-modal="true" aria-labelledby="tool-editor-title">
    <header><div><span className="eyebrow">HERRAMIENTA PERSONALIZADA</span><h2 id="tool-editor-title">{tool.name ? `Editar ${tool.name}` : 'Nueva herramienta'}</h2></div><button type="button" className="icon-button" onClick={onClose} aria-label="Cerrar"><X size={18} /></button></header>
    <div className="drawer-fields tool-editor-fields">
      <div className="tool-form-grid"><label className="field-label">Nombre para la IA<input value={draft.name} maxLength={64} onChange={(event) => setDraft({ ...draft, name: event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_').replace(/^[^a-z]+/, '') })} placeholder="consultar_puntos" /><small>snake_case, empieza con letra.</small></label><label className="field-label">ID interno<input value={draft.id || 'Se genera al guardar'} readOnly /></label></div>
      <label className="field-label">Descripción para la IA<textarea rows={3} maxLength={500} value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} placeholder="Qué hace y en qué casos debe usarla…" /></label>
      <label className="drawer-check"><input type="checkbox" checked={draft.enabled} onChange={(event) => setDraft({ ...draft, enabled: event.target.checked })} /> Activada para el agente</label>
      <div className="custom-tool-parameters"><div className="custom-tool-heading"><div><b>Parámetros</b><small>Datos que la IA debe llenar al llamar esta herramienta.</small></div><button type="button" className="secondary-button" disabled={draft.parameters.length >= 16} onClick={() => setDraft({ ...draft, parameters: [...draft.parameters, { name: `param_${draft.parameters.length + 1}`, type: 'string', description: '', required: true, enumValues: [] }] })}><Plus size={13} />Agregar campo</button></div>
        {draft.parameters.map((parameter, index) => <div className="custom-tool-param" key={`${parameter.name}-${index}`}><div className="tool-form-grid"><label className="field-label">Nombre<input value={parameter.name} maxLength={64} onChange={(event) => updateParameter(index, { name: event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_').replace(/^[^a-z]+/, '') })} placeholder="customer_phone" /></label><label className="field-label">Tipo<select value={parameter.type} onChange={(event) => updateParameter(index, { type: event.target.value as AgentToolParameter['type'], enumValues: event.target.value === 'enum' ? (parameter.enumValues.length ? parameter.enumValues : ['opcion_1']) : [] })}><option value="string">Texto</option><option value="number">Número</option><option value="integer">Entero</option><option value="boolean">Sí / No</option><option value="enum">Lista de opciones</option></select></label></div><label className="field-label">Descripción del parámetro<input value={parameter.description} maxLength={300} onChange={(event) => updateParameter(index, { description: event.target.value })} placeholder="Número celular del socio" /></label>{parameter.type === 'enum' && <label className="field-label">Opciones separadas por coma<input value={parameter.enumValues.join(', ')} onChange={(event) => updateParameter(index, { enumValues: event.target.value.split(',').map((value) => value.trim()).filter(Boolean) })} /></label>}<div className="param-controls"><label className="drawer-check"><input type="checkbox" checked={parameter.required} onChange={(event) => updateParameter(index, { required: event.target.checked })} /> Obligatorio</label><button type="button" className="menu-remove" onClick={() => setDraft({ ...draft, parameters: draft.parameters.filter((_, i) => i !== index) })}>Quitar</button></div></div>)}
      </div>
      <label className="field-label">Acción<select value={draft.action.type} onChange={(event) => setActionType(event.target.value as AgentCustomTool['action']['type'])}><option value="send_message">Meta · Enviar mensaje</option><option value="send_image">Meta · Enviar imagen</option><option value="send_message_with_image">Meta · Enviar mensaje con imagen</option><option value="http_request">Solicitud HTTP</option></select></label>
      {draft.action.type === 'send_message' && <label className="field-label">Texto a enviar<textarea rows={4} maxLength={4000} value={draft.action.textTemplate} onChange={(event) => setDraft((current) => current.action.type === 'send_message' ? { ...current, action: { ...current.action, textTemplate: event.target.value } } : current)} placeholder="Tu saldo actual es {{points}} puntos." /><small>Usa {'{{nombre_parametro}}'} para insertar valores.</small></label>}
      {imageAction && <><label className="field-label">URL HTTPS de imagen<input maxLength={2048} value={imageAction.imageUrlTemplate} onChange={(event) => setDraft((current) => current.action.type === 'send_image' || current.action.type === 'send_message_with_image' ? { ...current, action: { ...current.action, imageUrlTemplate: event.target.value } } : current)} placeholder="https://dulcetentaciongt.com/imagen.jpg" /><small>Meta debe poder acceder públicamente a la imagen. Puedes insertar parámetros con {'{{nombre_parametro}}'}.</small></label>{draft.action.type === 'send_message_with_image' && <label className="field-label">Texto junto a la imagen<textarea rows={3} maxLength={1000} value={draft.action.captionTemplate} onChange={(event) => setDraft((current) => current.action.type === 'send_message_with_image' ? { ...current, action: { ...current.action, captionTemplate: event.target.value } } : current)} placeholder="Te comparto la información solicitada 😊" /><small>Este texto se envía como pie de foto de WhatsApp.</small></label>}</>}
      {httpAction && <>
        <div className="tool-form-grid"><label className="field-label">Método<select value={httpAction.method} onChange={(event) => updateHttpAction({ method: event.target.value as 'GET' | 'POST' | 'PUT' | 'PATCH' })}><option>GET</option><option>POST</option><option>PUT</option><option>PATCH</option></select></label><label className="field-label">URL HTTPS<input value={httpAction.url} onChange={(event) => updateHttpAction({ url: event.target.value })} placeholder="https://api.example.com/customers/{{phone}}" /></label></div>
        <div className="custom-tool-parameters"><div className="custom-tool-heading"><div><b>Headers</b><small>Para Authorization usa {'{{secret:ENV_NAME}}'}.</small></div><button type="button" className="secondary-button" disabled={httpAction.headers.length >= 10} onClick={() => updateHttpAction({ headers: [...httpAction.headers, { name: 'Content-Type', value: 'application/json' }] })}><Plus size={13} />Agregar</button></div>{httpAction.headers.map((header, index) => <div className="tool-form-grid" key={index}><label className="field-label">Nombre<input value={header.name} onChange={(event) => updateHttpAction({ headers: httpAction.headers.map((item, i) => i === index ? { ...item, name: event.target.value } : item) })} /></label><label className="field-label">Valor<input value={header.value} onChange={(event) => updateHttpAction({ headers: httpAction.headers.map((item, i) => i === index ? { ...item, value: event.target.value } : item) })} /></label></div>)}</div>
        <label className="field-label">Body JSON<textarea rows={5} maxLength={8000} value={httpAction.bodyTemplate ?? ''} onChange={(event) => updateHttpAction({ bodyTemplate: event.target.value || null })} placeholder={'{\n  "phone": {{phone}}\n}'} /><small>Deja el body vacío para GET. Inserta variables como JSON con {'{{phone}}'} sin comillas.</small></label>
      </>}
    </div>
    <footer>{tool.id && <button type="button" className="drawer-delete" onClick={() => onDelete(tool.id)}>Eliminar</button>}<button type="button" className="secondary-button" onClick={onClose}>Cancelar</button><button type="button" className="primary-button" onClick={() => onSave(draft)}>Guardar herramienta</button></footer>
  </aside></div>;
}

export function App() {
  const [user, setUser] = useState<AdminUser | null>(null);
  const [ready, setReady] = useState(false);
  const [page, setPage] = useState<Page>('inbox');
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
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
    setSelectedId(conversation.id);
    setMobileChatOpen(true);
    setPage('inbox');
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
  if (!user) return <Login onLogin={(next) => setUser(next)} />;

  const navItems: Array<{ key: Page; label: string; icon: typeof Inbox; count?: number }> = [
    { key: 'inbox', label: 'Bandeja', icon: Inbox, count: unreadCount },
    { key: 'contacts', label: 'Contactos', icon: Users, count: conversations.length },
    { key: 'orders', label: 'Pedidos', icon: ClipboardList },
    { key: 'pipeline', label: 'Pipeline', icon: Columns3 },
    { key: 'menu', label: 'Productos', icon: Package },
    { key: 'agent', label: 'Agente', icon: WandSparkles },
    { key: 'settings', label: 'Ajustes', icon: Settings2 },
  ];

  return <main className={`dashboard ${page === 'inbox' && mobileChatOpen ? 'mobile-chat-open' : ''}`}>
    <aside className="rail">
      <div className="rail-brand"><div className="brand-symbol">dt<span /></div><div><b>dulce<span>·</span>CRM</b><small>CONTROL ROOM</small></div></div>
      <div className="rail-label">ESPACIO DE TRABAJO</div>
      <nav className="primary-nav" aria-label="Navegación principal">
        {navItems.map(({ key, label, icon: Icon, count }) => <button key={key} className={page === key ? 'active' : ''} onClick={() => { setPage(key); setMobileChatOpen(false); if (key === 'contacts') setFilter('all'); }}><Icon size={17} /><span>{label}</span>{count ? <i>{count > 99 ? '99+' : count}</i> : null}</button>)}
      </nav>
      <div className="rail-spacer" />
      <div className="rail-status"><span className="status-light" /><span>API conectada</span><Activity size={14} /></div>
      <div className="rail-user"><div className="user-badge">{initials(user.email)}</div><div className="rail-user-copy"><strong>{user.email.split('@')[0]}</strong><span>Administrador</span></div><button onClick={() => void logout()} aria-label="Cerrar sesión" title="Cerrar sesión"><LogOut size={16} /></button></div>
    </aside>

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
            return <div key={message.wamid} className={`message-row ${outgoing ? 'outgoing' : 'incoming'}`}><div className="message-bubble">{!outgoing && <span className="message-author">{selected.displayName}</span>}{['image', 'audio'].includes(message.type) ? <Media conversationId={selected.id} message={message} onOpenImage={setImagePreviewUrl} onImageLoad={() => { if (message.wamid === messages.at(-1)?.wamid && historyRef.current) historyRef.current.scrollTop = historyRef.current.scrollHeight; }} /> : <p>{messageText(message)}</p>}{typeof message.payload.caption === 'string' && <small className="media-caption">{message.payload.caption}</small>}<footer><time>{timeLabel(message.sentAt ?? message.receivedAt)}</time>{outgoing && <CheckCheck size={13} />}</footer></div></div>;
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

    {page === 'contacts' && <section className="page-workspace contacts-page"><header className="page-heading"><div><span className="eyebrow">DIRECTORIO DEL CRM</span><h1>Contactos</h1><p>Administra los nombres y el acceso del agente por contacto.</p></div><div className="page-count"><Users size={17} />{conversations.length} contactos</div></header><label className="search-input contacts-search"><Search size={16} /><input placeholder="Buscar por nombre o teléfono" value={search} onChange={(event) => setSearch(event.target.value)} /></label><div className="contact-table"><div className="table-head"><span>CONTACTO</span><span>TELÉFONO / BSUID</span><span>ÚLTIMO MENSAJE</span><span>ESTADO</span><span>AGENTE IA</span><span /></div>{filteredConversations.map((conversation, index) => <div className="contact-row" key={conversation.id}><div className="contact-table-person"><div className={`person-avatar tone-${index % 5}`}>{initials(conversation.displayName)}</div><span><b>{conversation.displayName}</b><small>{conversation.customName ? 'Nombre personalizado' : conversation.metaName ? 'Nombre de WhatsApp' : 'Sin nombre de perfil'}</small></span></div><span className="table-secondary">{conversation.peerPhone || conversation.peerUserId || '—'}</span><span className="table-secondary">{timeLabel(conversation.latestMessage.sentAt ?? conversation.latestMessage.receivedAt)}</span><span className={`contact-state ${conversation.unread ? 'new' : ''}`}>{conversation.unread ? 'Por atender' : 'Al día'}</span><button className={`contact-agent-toggle ${conversation.agentStatus?.status === 'disabled' ? 'disabled' : ''}`} onClick={() => void toggleContactAgent(conversation)}>{conversation.agentStatus?.status === 'disabled' ? 'Bloqueado' : 'Activo'}</button><button className="table-edit" onClick={() => beginContactEdit(conversation)}><Pencil size={14} /> Editar</button></div>)}{filteredConversations.length === 0 && <EmptyState icon={Users} title="No hay contactos" detail="Los contactos aparecen con sus conversaciones." />}</div></section>}

    {page === 'pipeline' && <PipelineBoard items={pipelineCards} loading={loadingPipeline} hasMore={pipelineHasMore} onOpen={openConversation} onMove={(id, stage) => void movePipeline(id, stage)} onLose={setLostTarget} />}

    {page === 'orders' && <section className="page-workspace orders-page"><header className="page-heading"><div><span className="eyebrow">SEGUIMIENTO</span><h1>Pedidos</h1><p>Revisa los pedidos guardados por el agente y márcalos cuando estén registrados.</p></div><div className="page-count"><ClipboardList size={17} />{orders.length} {orderView === 'pending' ? 'pendientes' : 'registrados'}</div></header><div className="orders-tabs"><button className={orderView === 'pending' ? 'active' : ''} onClick={() => setOrderView('pending')}>Pendientes</button><button className={orderView === 'registered' ? 'active' : ''} onClick={() => setOrderView('registered')}>Registrados</button></div>{loadingOrders ? <div className="page-loading">Cargando pedidos…</div> : orders.length === 0 ? <EmptyState icon={ClipboardList} title={orderView === 'pending' ? 'No hay pedidos pendientes' : 'Aún no hay pedidos registrados'} detail="Los nuevos pedidos aparecerán aquí." /> : <div className="orders-grid">{orders.map((order) => <article className="order-card" key={order.id}><header><div><span className="order-ref">{order.reference}</span><h2>{order.customerName}</h2><span>{order.peerPhone || 'Sin número de teléfono'}</span></div><span className={`order-label ${orderView}`}>{orderView === 'pending' ? 'Pendiente' : 'Registrado'}</span></header><div className="order-meta"><span><Clock3 size={13} />{new Date(order.requestedAt).toLocaleString('es-GT', { dateStyle: 'medium', timeStyle: 'short' })}</span><span>{order.fulfillment === 'delivery' ? 'Entrega' : 'Recoger en local'}</span></div><ul>{order.items.map((item) => <li key={item.id}><span><b>{item.quantity}×</b> {item.name}</span><strong>Q{item.lineTotal}</strong></li>)}</ul>{order.deliveryAddress && <p className="order-note"><b>Dirección:</b> {order.deliveryAddress}</p>}{order.customerNotes && <p className="order-note"><b>Notas:</b> {order.customerNotes}</p>}<footer><span>{order.paymentStatus === 'PENDING' ? 'Pago pendiente' : order.paymentStatus === 'VERIFIED' ? 'Pago verificado' : 'Pago opcional'} · <b>Q{order.total}</b></span>{orderView === 'pending' && <button disabled={registeringOrder === order.id} onClick={() => void registerOrder(order)}>{registeringOrder === order.id ? 'Guardando…' : 'Pedido registrado'}</button>}</footer></article>)}</div>}</section>}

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
    <nav className="mobile-tabs"><button className={page === 'inbox' ? 'active' : ''} onClick={() => { setPage('inbox'); setMobileChatOpen(false); }}><Inbox size={17} />Bandeja</button><button className={page === 'contacts' ? 'active' : ''} onClick={() => { setPage('contacts'); setMobileChatOpen(false); setFilter('all'); }}><Users size={17} />Contactos</button><button className={page === 'orders' ? 'active' : ''} onClick={() => { setPage('orders'); setMobileChatOpen(false); }}><ClipboardList size={17} />Pedidos</button><button className={page === 'pipeline' ? 'active' : ''} onClick={() => { setPage('pipeline'); setMobileChatOpen(false); }}><Columns3 size={17} />Pipeline</button><button className={page === 'menu' ? 'active' : ''} onClick={() => { setPage('menu'); setMobileChatOpen(false); }}><Package size={17} />Productos</button><button className={page === 'agent' ? 'active' : ''} onClick={() => { setPage('agent'); setMobileChatOpen(false); }}><WandSparkles size={17} />Agente</button><button className={page === 'settings' ? 'active' : ''} onClick={() => { setPage('settings'); setMobileChatOpen(false); }}><Settings2 size={17} />Ajustes</button></nav>
  </main>;
}
