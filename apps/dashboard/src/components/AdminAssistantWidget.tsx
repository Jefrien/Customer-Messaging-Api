import type { FormEvent } from 'react'
import {
  MessageCircle,
  MessageSquare,
  Plus,
  Send,
  Sparkles,
  X,
} from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type {
  AdminAssistantMessage,
  AgentConfiguration,
  AgentConfigurationInput,
  Conversation,
} from '../lib/api'
import { changedConfigurationLabels } from '../lib/configuration-diff'

interface AdminAssistantWidgetProps {
  open: boolean
  messages: AdminAssistantMessage[]
  draft: string
  busy: boolean
  proposal: AgentConfigurationInput | null
  conversationContextId: string | null
  conversations: Conversation[]
  configuration: AgentConfiguration | null
  apiKeyConfigured: boolean
  onToggle: () => void
  onNewChat: () => void
  onClose: () => void
  onConversationContextChange: (id: string | null) => void
  onDraftChange: (draft: string) => void
  onSend: (event: FormEvent<HTMLFormElement>) => void
  onDiscardProposal: () => void
  onReviewProposal: () => void
}

export function AdminAssistantWidget(props: AdminAssistantWidgetProps) {
  const {
    open,
    messages,
    draft,
    busy,
    proposal,
    conversationContextId,
    conversations,
    configuration,
    apiKeyConfigured,
    onToggle,
    onNewChat,
    onClose,
    onConversationContextChange,
    onDraftChange,
    onSend,
    onDiscardProposal,
    onReviewProposal,
  } = props

  return (
    <>
      <button
        type="button"
        className={`admin-chat-launcher ${open ? 'open' : ''}`}
        onClick={onToggle}
        aria-label={
          open ? 'Cerrar asistente' : 'Abrir asistente de configuración'
        }
      >
        <MessageSquare size={19} />
        <span>Asistente</span>
        {proposal != null && <i />}
      </button>
      {open && (
        <aside
          className="admin-chat-float"
          aria-label="Asistente de configuración"
        >
          <header>
            <div className="admin-chat-float-title">
              <span className="settings-icon gold">
                <Sparkles size={16} />
              </span>
              <span>
                <b>Asistente de configuración</b>
                <small>
                  {proposal != null
                    ? 'Hay una propuesta pendiente'
                    : 'Disponible en todo el dashboard'}
                </small>
              </span>
            </div>
            <div className="admin-chat-float-actions">
              <button
                type="button"
                className="secondary-button"
                disabled={busy}
                onClick={onNewChat}
              >
                <Plus size={13} />
                Nuevo chat
              </button>
              <button
                type="button"
                className="icon-button"
                onClick={onClose}
                aria-label="Cerrar asistente"
              >
                <X size={17} />
              </button>
            </div>
          </header>
          <label className="admin-chat-context">
            Contexto de análisis
            <select
              value={conversationContextId ?? ''}
              onChange={(event) =>
                onConversationContextChange(event.target.value || null)
              }
            >
              <option value="">Sin conversación adjunta</option>
              {conversations.map((conversation) => (
                <option key={conversation.id} value={conversation.id}>
                  {conversation.displayName} ·{' '}
                  {conversation.peerPhone ||
                    conversation.peerUserId ||
                    'sin número'}
                </option>
              ))}
            </select>
            <small>
              Si la adjuntas, el asistente revisará sus últimos 100 mensajes al
              responder.
            </small>
          </label>
          <div className="admin-chat-messages">
            {messages.length === 0 && (
              <div className="admin-chat-empty">
                <MessageCircle size={22} />
                <b>¿Qué quieres mejorar?</b>
                <span>
                  Pide una revisión del tono, respuestas, precios, continuidad o
                  del uso de herramientas.
                </span>
              </div>
            )}
            {messages.map((message, index) => (
              <article
                className={`admin-chat-message ${message.role}`}
                key={`${message.role}-${index}`}
              >
                <span>{message.role === 'user' ? 'Tú' : 'Asistente'}</span>
                <div className="admin-chat-message-body">
                  {message.role === 'assistant' ? (
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>
                      {message.content}
                    </ReactMarkdown>
                  ) : (
                    message.content
                  )}
                </div>
              </article>
            ))}
            {busy && (
              <div className="admin-chat-thinking">
                <i />
                <i />
                <i /> Revisando contexto…
              </div>
            )}
          </div>
          {proposal != null && (
            <div className="admin-proposal">
              <div>
                <b>Propuesta lista para revisar</b>
                <span>
                  {configuration != null
                    ? changedConfigurationLabels(configuration, proposal).join(
                        ' · ',
                      ) || 'Sin cambios detectados'
                    : 'Cargando configuración…'}
                </span>
              </div>
              <button
                type="button"
                className="secondary-button"
                onClick={onDiscardProposal}
              >
                Descartar
              </button>
              <button
                type="button"
                className="primary-button"
                disabled={configuration == null}
                onClick={onReviewProposal}
              >
                Revisar propuesta
              </button>
            </div>
          )}
          <form className="admin-chat-form" onSubmit={onSend}>
            <textarea
              rows={2}
              maxLength={3000}
              value={draft}
              onChange={(event) => onDraftChange(event.target.value)}
              placeholder={
                apiKeyConfigured
                  ? 'Describe el cambio que necesitas…'
                  : 'Configura primero la API key en Ajustes'
              }
              disabled={!apiKeyConfigured || busy}
            />
            <button
              type="submit"
              className="primary-button"
              disabled={!apiKeyConfigured || busy || !draft.trim()}
              aria-label="Enviar solicitud"
            >
              <Send size={16} />
            </button>
          </form>
          <small className="admin-chat-footnote">
            Las propuestas solo se aplican cuando revisas y publicas los
            cambios.
          </small>
        </aside>
      )}
    </>
  )
}
