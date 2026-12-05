import type { FormEvent, RefObject } from 'react'
import {
  Activity,
  ArrowLeft,
  Bot,
  CheckCheck,
  MessageCircle,
  MoreHorizontal,
  Pencil,
  Phone,
  Plus,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  UserRound,
  Users,
} from 'lucide-react'
import type {
  AgentState,
  Conversation,
  ConversationActivity,
  ConversationMessage,
} from '../lib/api'
import { initials, messageText, timeLabel } from '../lib/presentation'
import { pipelineStages } from '../lib/pipeline-metadata'
import { ConversationMedia } from './ConversationMedia'
import { EmptyState } from './EmptyState'
import { InternalActivity } from './InternalActivity'

type InboxFilter = 'all' | 'unread' | 'agent' | 'team'

interface InboxPageProps {
  conversations: Conversation[]
  filteredConversations: Conversation[]
  selected: Conversation | null
  selectedId: string | null
  unreadCount: number
  search: string
  filter: InboxFilter
  messages: ConversationMessage[]
  activities: ConversationActivity[]
  agentState: AgentState | null
  historyRef: RefObject<HTMLDivElement | null>
  loadingMessages: boolean
  loadingOlderMessages: boolean
  draft: string
  sending: boolean
  onSearch: (value: string) => void
  onFilter: (value: InboxFilter) => void
  onRefresh: () => void
  onOpenConversation: (conversation: Conversation) => void
  onBack: () => void
  onOpenAgentTrace: () => void
  onLoadOlderMessages: () => void
  onSendMessage: (event: FormEvent) => void
  onDraftChange: (value: string) => void
  onImagePreview: (url: string) => void
  onToggleAgent: () => void
  onResetContext: () => void
  onEditContact: (conversation: Conversation) => void
}

export function InboxPage(props: InboxPageProps) {
  const {
    conversations,
    filteredConversations,
    selected,
    selectedId,
    unreadCount,
    search,
    filter,
    messages,
    activities,
    agentState,
    historyRef,
    loadingMessages,
    loadingOlderMessages,
    draft,
    sending,
    onSearch,
    onFilter,
    onRefresh,
    onOpenConversation,
    onBack,
    onOpenAgentTrace,
    onLoadOlderMessages,
    onSendMessage,
    onDraftChange,
    onImagePreview,
    onToggleAgent,
    onResetContext,
    onEditContact,
  } = props

  return (
    <>
      <section className="conversation-column">
        <header className="page-heading">
          <div>
            <span className="eyebrow">ATENCIÓN AL CLIENTE</span>
            <h1>Bandeja</h1>
          </div>
          <button
            className="icon-button"
            title="Actualizar"
            onClick={onRefresh}
          >
            <RotateCcw size={16} />
          </button>
        </header>
        <label className="search-input">
          <Search size={16} />
          <input
            placeholder="Buscar chats o mensajes"
            value={search}
            onChange={(event) => onSearch(event.target.value)}
          />
          <kbd>⌘ K</kbd>
        </label>
        <div className="conversation-filters">
          {(
            [
              ['all', 'Todos'],
              ['unread', 'Nuevos'],
              ['agent', 'Agente'],
              ['team', 'Equipo'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              className={filter === key ? 'selected' : ''}
              onClick={() => onFilter(key)}
            >
              {label}
              {key === 'unread' && unreadCount > 0 ? (
                <b>{unreadCount}</b>
              ) : null}
            </button>
          ))}
        </div>
        <div className="column-label">
          <span>CONVERSACIONES RECIENTES</span>
          <span>{filteredConversations.length}</span>
        </div>
        <div className="conversation-rows">
          {filteredConversations.length === 0 ? (
            <EmptyState
              icon={MessageCircle}
              title={search ? 'Sin resultados' : 'Todo está al día'}
              detail={
                search
                  ? 'Prueba buscar por otro nombre o teléfono.'
                  : 'Las conversaciones nuevas aparecerán aquí.'
              }
            />
          ) : (
            filteredConversations.map((conversation, index) => (
              <button
                key={conversation.id}
                className={`conversation-card ${selectedId === conversation.id ? 'current' : ''}`}
                onClick={() => onOpenConversation(conversation)}
              >
                <div className={`person-avatar tone-${index % 5}`}>
                  {initials(conversation.displayName)}
                  {conversation.unread && <i />}
                </div>
                <div className="conversation-card-content">
                  <div className="conversation-card-top">
                    <strong>{conversation.displayName}</strong>
                    <time>
                      {timeLabel(
                        conversation.latestMessage.sentAt ??
                          conversation.latestMessage.receivedAt,
                      )}
                    </time>
                  </div>
                  <div className="conversation-preview">
                    <span>{messageText(conversation.latestMessage)}</span>
                    {conversation.unread && <b />}
                  </div>
                  <div className="conversation-card-meta">
                    <span
                      className={
                        conversation.agentStatus?.status !== 'enabled'
                          ? 'team-tag'
                          : 'agent-tag'
                      }
                    >
                      {conversation.agentStatus?.status === 'disabled'
                        ? 'IA DESACTIVADA'
                        : conversation.agentStatus?.status === 'paused'
                          ? 'EQUIPO'
                          : 'AGENTE'}
                    </span>
                    <span>
                      {conversation.peerPhone || conversation.peerUserId}
                    </span>
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
      </section>

      <section className="chat-workspace">
        {selected == null ? (
          <div className="chat-welcome">
            <div className="welcome-symbol">
              <MessageCircle size={32} />
              <span>
                <Sparkles size={16} />
              </span>
            </div>
            <span className="eyebrow">CRM · DULCE TENTACIÓN</span>
            <h2>
              Conversaciones
              <br />
              <em>conectadas.</em>
            </h2>
            <p>
              Selecciona un chat para ver el historial, responder y administrar
              al agente.
            </p>
            <div className="welcome-metrics">
              <div>
                <b>{conversations.length}</b>
                <span>conversaciones</span>
              </div>
              <i />
              <div>
                <b>{unreadCount}</b>
                <span>por atender</span>
              </div>
            </div>
          </div>
        ) : (
          <>
            <header className="chat-header">
              <button
                className="mobile-back icon-button"
                onClick={onBack}
                aria-label="Volver a la bandeja"
              >
                <ArrowLeft size={19} />
              </button>
              <div className="person-avatar tone-1 large-avatar">
                {initials(selected.displayName)}
              </div>
              <div className="chat-heading-copy">
                <strong>{selected.displayName}</strong>
                <span>
                  <Phone size={12} />
                  {selected.peerPhone || selected.peerUserId || 'WhatsApp'}
                </span>
              </div>
              <span className="pipeline-stage-badge">
                {pipelineStages.find(
                  (item) => item.id === selected.pipelineStage,
                )?.label ?? 'Nuevo'}
              </span>
              <span className="chat-channel">
                <span /> WhatsApp conectado
              </span>
              <button
                className="icon-button agent-trace-trigger"
                onClick={onOpenAgentTrace}
                aria-label="Ver actividad del agente"
                title="Actividad del agente"
              >
                <Activity size={18} />
              </button>
              <button className="icon-button">
                <MoreHorizontal size={19} />
              </button>
            </header>
            {agentState?.status !== 'enabled' && (
              <div className="takeover-notice">
                <div>
                  <UserRound size={15} />
                  <span>
                    <b>
                      {agentState?.status === 'disabled'
                        ? 'Agente bloqueado para este contacto'
                        : 'El equipo tiene el control'}
                    </b>
                    <small>
                      {agentState?.status === 'disabled'
                        ? 'Solo se habilita desde Contactos.'
                        : 'El agente está pausado para esta conversación.'}
                    </small>
                  </span>
                </div>
                {agentState?.status === 'paused' && (
                  <button onClick={onToggleAgent}>Reactivar</button>
                )}
              </div>
            )}
            <MessageHistory
              messages={messages}
              activities={activities}
              selected={selected}
              agentState={agentState}
              historyRef={historyRef}
              loadingMessages={loadingMessages}
              loadingOlderMessages={loadingOlderMessages}
              onLoadOlderMessages={onLoadOlderMessages}
              onImagePreview={onImagePreview}
            />
            <div className="reply-area">
              <div className="reply-context">
                <span>
                  <ShieldCheck size={13} /> Respondes como administrador
                </span>
                <span>Enviar toma el control del agente</span>
              </div>
              <form className="reply-box" onSubmit={onSendMessage}>
                <button
                  type="button"
                  aria-label="Adjuntar archivo"
                  title="Adjuntos multimedia disponibles en el historial"
                >
                  <Plus size={19} />
                </button>
                <textarea
                  rows={1}
                  value={draft}
                  onChange={(event) => onDraftChange(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && !event.shiftKey) {
                      event.preventDefault()
                      event.currentTarget.form?.requestSubmit()
                    }
                  }}
                  placeholder="Escribe una respuesta…"
                />
                <button
                  type="submit"
                  className="send-button"
                  disabled={sending || !draft.trim()}
                  aria-label="Enviar mensaje"
                >
                  <Send size={17} />
                </button>
              </form>
            </div>
          </>
        )}
      </section>

      <aside className="detail-panel">
        {selected != null ? (
          <>
            <div className="detail-heading">
              <span>DETALLES DEL CONTACTO</span>
              <button
                onClick={() => onEditContact(selected)}
                aria-label="Editar contacto"
              >
                <Pencil size={15} />
              </button>
            </div>
            <div className="contact-profile">
              <div className="person-avatar tone-2 profile-avatar">
                {initials(selected.displayName)}
              </div>
              <h2>{selected.displayName}</h2>
              <span>
                {selected.peerPhone ||
                  selected.peerUserId ||
                  'Sin teléfono disponible'}
              </span>
              <button onClick={() => onEditContact(selected)}>
                <Pencil size={13} /> Editar nombre
              </button>
            </div>
            <div className="detail-divider" />
            <div className="detail-section">
              <div className="section-title">
                <span>ASISTENTE</span>
                <span
                  className={`agent-state-pill ${agentState?.status !== 'enabled' ? 'paused' : ''}`}
                >
                  <i />
                  {agentState?.status === 'disabled'
                    ? 'Bloqueado'
                    : agentState?.status === 'paused'
                      ? 'Pausado'
                      : 'Activo'}
                </span>
              </div>
              <p>
                {agentState?.status === 'disabled'
                  ? 'Desactivado permanentemente desde Contactos.'
                  : agentState?.status === 'paused'
                    ? 'Las respuestas automáticas están detenidas.'
                    : 'El agente puede responder a los mensajes entrantes.'}
              </p>
              {agentState?.status !== 'disabled' && (
                <button className="control-button" onClick={onToggleAgent}>
                  <Bot size={15} />
                  {agentState?.status === 'paused'
                    ? 'Reactivar agente'
                    : 'Pausar agente'}
                </button>
              )}
              <button className="text-control" onClick={onResetContext}>
                <RotateCcw size={14} /> Reiniciar contexto
              </button>
            </div>
            <div className="detail-divider" />
            <div className="detail-section">
              <span className="section-eyebrow">CUENTA</span>
              <div className="info-line">
                <span>Canal</span>
                <b>WhatsApp</b>
              </div>
              <div className="info-line">
                <span>Número</span>
                <b>{selected.peerPhone || 'No disponible'}</b>
              </div>
              <div className="info-line">
                <span>Contacto de Meta</span>
                <b>{selected.metaName || 'Sin nombre'}</b>
              </div>
              <div className="info-line">
                <span>Origen reciente</span>
                <b>
                  {selected.latestMessage.origin === 'CUSTOMER'
                    ? 'Cliente'
                    : selected.latestMessage.origin === 'WHATSAPP_BUSINESS_APP'
                      ? 'App Business'
                      : 'CRM'}
                </b>
              </div>
            </div>
          </>
        ) : (
          <EmptyState
            icon={Users}
            title="Ficha de contacto"
            detail="Selecciona una conversación para consultar y editar los datos del contacto."
          />
        )}
      </aside>
    </>
  )
}

interface MessageHistoryProps {
  messages: ConversationMessage[]
  activities: ConversationActivity[]
  selected: Conversation
  agentState: AgentState | null
  historyRef: RefObject<HTMLDivElement | null>
  loadingMessages: boolean
  loadingOlderMessages: boolean
  onLoadOlderMessages: () => void
  onImagePreview: (url: string) => void
}

function MessageHistory(props: MessageHistoryProps) {
  const {
    messages,
    activities,
    selected,
    agentState,
    historyRef,
    loadingMessages,
    loadingOlderMessages,
    onLoadOlderMessages,
    onImagePreview,
  } = props
  const entries = [
    ...messages.map((message) => ({
      kind: 'message' as const,
      at: message.sentAt ?? message.receivedAt,
      key: message.wamid,
      message,
    })),
    ...activities.map((activity) => ({
      kind: 'activity' as const,
      at: activity.createdAt,
      key: `activity-${activity.id}`,
      activity,
    })),
  ].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))

  return (
    <div
      className="message-history"
      ref={historyRef}
      onScroll={(event) => {
        if (event.currentTarget.scrollTop < 100) onLoadOlderMessages()
      }}
    >
      <div className="history-date">MENSAJES RECIENTES</div>
      {loadingOlderMessages && (
        <div className="history-loading">Cargando mensajes anteriores…</div>
      )}
      {loadingMessages ? (
        <div className="history-loading">Cargando historial…</div>
      ) : entries.length === 0 ? (
        <EmptyState
          icon={MessageCircle}
          title="Aún no hay mensajes"
          detail="Los mensajes aparecerán aquí cuando estén disponibles."
        />
      ) : (
        entries.map((entry) => {
          if (entry.kind === 'activity') {
            return (
              <InternalActivity key={entry.key} activity={entry.activity} />
            )
          }
          const { message } = entry
          const outgoing = message.origin !== 'CUSTOMER'
          return (
            <div
              key={message.wamid}
              className={`message-row ${outgoing ? 'outgoing' : 'incoming'}`}
            >
              <div className="message-bubble">
                {!outgoing && (
                  <span className="message-author">{selected.displayName}</span>
                )}
                {['image', 'audio'].includes(message.type) ? (
                  <ConversationMedia
                    conversationId={selected.id}
                    message={message}
                    onOpenImage={onImagePreview}
                    onImageLoad={() => {
                      if (
                        message.wamid === messages.at(-1)?.wamid &&
                        historyRef.current != null
                      ) {
                        historyRef.current.scrollTop =
                          historyRef.current.scrollHeight
                      }
                    }}
                  />
                ) : (
                  <p>{messageText(message)}</p>
                )}
                {typeof message.payload.caption === 'string' && (
                  <small className="media-caption">
                    {message.payload.caption}
                  </small>
                )}
                <footer>
                  <time>{timeLabel(message.sentAt ?? message.receivedAt)}</time>
                  {outgoing && <CheckCheck size={13} />}
                </footer>
              </div>
            </div>
          )
        })
      )}
      {agentState?.status === 'enabled' && agentState.isResponding && (
        <div className="message-row incoming" role="status" aria-live="polite">
          <div className="agent-typing-indicator">
            <span>El agente está respondiendo</span>
            <i>
              <b />
              <b />
              <b />
            </i>
          </div>
        </div>
      )}
      <div aria-hidden="true" />
    </div>
  )
}
