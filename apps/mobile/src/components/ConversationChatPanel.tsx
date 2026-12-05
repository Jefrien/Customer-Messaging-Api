import { lazy, Suspense, type FormEvent, type RefObject } from "react";
import {
  Bot,
  CheckCheck,
  ChevronLeft,
  CircleHelp,
  MoreHorizontal,
  Pencil,
  Send,
  Settings2,
  ShieldCheck,
  Sparkles,
  UserRound,
} from "lucide-react";
import type {
  AgentState,
  Conversation,
  ConversationActivity,
  ConversationMessage,
} from "../lib/api";
import { formatTime, initials, messageText } from "../lib/presentation";
import { stages } from "../lib/pipeline-metadata";
import { Button } from "./ui/button";

const ConversationMedia = lazy(() =>
  import("./ConversationMedia").then((module) => ({
    default: module.ConversationMedia,
  })),
);

interface ConversationChatPanelProps {
  conversation: Conversation;
  agentState: AgentState | null;
  messages: ConversationMessage[];
  activities: ConversationActivity[];
  historyRef: RefObject<HTMLDivElement | null>;
  loadingMessages: boolean;
  loadingOlderMessages: boolean;
  menuOpen: boolean;
  draft: string;
  sending: boolean;
  onBack: () => void;
  onLoadOlderMessages: () => void;
  onToggleAgent: () => void;
  onToggleContactAgent: () => void;
  onOpenNameEditor: () => void;
  onResetContext: () => void;
  onOpenSettings: () => void;
  onMenuOpenChange: (open: boolean) => void;
  onImagePreview: (url: string) => void;
  onDraftChange: (value: string) => void;
  onSendMessage: (event: FormEvent) => void;
}

export function ConversationChatPanel(props: ConversationChatPanelProps) {
  const {
    conversation,
    agentState,
    messages,
    activities,
    historyRef,
    loadingMessages,
    loadingOlderMessages,
    menuOpen,
    draft,
    sending,
    onBack,
    onLoadOlderMessages,
    onToggleAgent,
    onToggleContactAgent,
    onOpenNameEditor,
    onResetContext,
    onOpenSettings,
    onMenuOpenChange,
    onImagePreview,
    onDraftChange,
    onSendMessage,
  } = props;
  const displayName =
    conversation.displayName ||
    conversation.peerPhone ||
    conversation.peerUserId ||
    "Contacto";

  const historyEntries = [
    ...messages.map((message) => ({
      kind: "message" as const,
      at: message.sentAt ?? message.receivedAt,
      key: message.wamid,
      message,
    })),
    ...activities.map((activity) => ({
      kind: "activity" as const,
      at: activity.createdAt,
      key: `activity-${activity.id}`,
      activity,
    })),
  ].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));

  return (
    <>
      <header className="chat-header">
        <Button
          variant="ghost"
          size="icon"
          className="back-button"
          aria-label="Volver a la bandeja"
          onClick={onBack}
        >
          <ChevronLeft size={22} />
        </Button>
        <div className="avatar avatar-chat">{initials(displayName)}</div>
        <div className="chat-person">
          <strong>{displayName}</strong>
          <span>
            <i /> WhatsApp · conversación activa
          </span>
          <small className="pipeline-stage-badge">
            {stages.find((stage) => stage.id === conversation.pipelineStage)
              ?.label ?? "Nuevo"}
          </small>
        </div>
        <div className="chat-header-actions">
          <button
            className={`agent-pill ${agentState?.status !== "enabled" ? "paused" : ""}`}
            onClick={() => {
              if (agentState?.status !== "disabled") onToggleAgent();
            }}
            title={agentTitle(agentState)}
          >
            <Sparkles size={14} />
            {agentLabel(agentState)}
          </button>
          <div className="menu-wrap">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Más controles"
              onClick={() => onMenuOpenChange(!menuOpen)}
            >
              <MoreHorizontal size={21} />
            </Button>
            {menuOpen && (
              <div className="action-menu">
                <button onClick={onOpenNameEditor}>
                  <Pencil size={16} /> Editar nombre
                </button>
                <button onClick={onToggleContactAgent}>
                  <Bot size={16} />
                  {agentState?.status === "disabled"
                    ? "Habilitar IA para este contacto"
                    : "Desactivar IA permanentemente"}
                </button>
                <button onClick={onResetContext}>
                  <Sparkles size={16} /> Reiniciar contexto
                </button>
                <button onClick={onOpenSettings}>
                  <Settings2 size={16} /> Ver ajustes
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {agentState?.status !== "enabled" && (
        <div className="takeover-banner">
          <div className="takeover-icon">
            <UserRound size={15} />
          </div>
          <span>
            <strong>
              {agentState?.status === "disabled"
                ? "Agente desactivado para este contacto."
                : "El equipo tiene el control."}
            </strong>{" "}
            {agentState?.status === "disabled"
              ? "El bloqueo se mantiene hasta que lo quites."
              : "El agente no responderá en este chat."}
          </span>
          {agentState?.status === "paused" && (
            <button onClick={onToggleAgent}>Reactivar agente</button>
          )}
        </div>
      )}

      <div
        className="chat-background"
        ref={historyRef}
        onScroll={(event) => {
          if (event.currentTarget.scrollTop < 90) onLoadOlderMessages();
        }}
      >
        <div className="date-chip">HOY</div>
        {loadingOlderMessages && (
          <div className="loading-history">Cargando mensajes anteriores…</div>
        )}
        {loadingMessages ? (
          <div className="loading-history">Cargando mensajes…</div>
        ) : historyEntries.length === 0 ? (
          <div className="message-empty">
            Todavía no hay mensajes en esta conversación.
          </div>
        ) : (
          historyEntries.map((entry) => {
            if (entry.kind === "activity")
              return (
                <div key={entry.key} className="pipeline-activity-row">
                  <span>{entry.activity.summary}</span>
                  <time>{formatTime(entry.activity.createdAt)}</time>
                </div>
              );
            const { message } = entry;
            const outgoing = message.origin !== "CUSTOMER";
            return (
              <div
                key={message.wamid}
                className={`message-line ${outgoing ? "outgoing" : "incoming"}`}
              >
                <div className="message-bubble">
                  {!outgoing && (
                    <span className="message-sender">{displayName}</span>
                  )}
                  {message.type === "image" || message.type === "audio" ? (
                    <Suspense
                      fallback={
                        <div className="media-loading">Cargando medio…</div>
                      }
                    >
                      <ConversationMedia
                        conversationId={conversation.id}
                        message={message}
                        onOpenImage={onImagePreview}
                      />
                    </Suspense>
                  ) : (
                    <p>{messageText(message)}</p>
                  )}
                  <div className="message-meta">
                    <time>
                      {formatTime(message.sentAt ?? message.receivedAt)}
                    </time>
                    {outgoing && (
                      <CheckCheck size={14} className="message-check" />
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
        {agentState?.status === "enabled" && agentState.isResponding && (
          <div
            className="message-line incoming"
            role="status"
            aria-live="polite"
          >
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
      </div>

      <div className="composer-area">
        <div className="composer-hint">
          <span>
            <ShieldCheck size={13} /> Respondes como equipo
          </span>
          <span>Al enviar, el agente se pausará</span>
        </div>
        <form className="composer" onSubmit={onSendMessage}>
          <button
            type="button"
            className="compose-plus"
            aria-label="Adjuntar (próximamente)"
          >
            +
          </button>
          <input
            value={draft}
            onChange={(event) => onDraftChange(event.target.value)}
            placeholder="Escribe un mensaje…"
            aria-label="Mensaje"
          />
          <div className="compose-tools">
            <button type="button" aria-label="Ayuda">
              <CircleHelp size={17} />
            </button>
            <Button
              size="icon"
              className="send-button"
              disabled={sending || !draft.trim()}
              aria-label="Enviar"
            >
              <Send size={17} />
            </Button>
          </div>
        </form>
      </div>
    </>
  );
}

function agentLabel(state: AgentState | null) {
  if (state?.status === "disabled") return "IA desactivada";
  if (state?.status === "paused") return "Equipo al mando";
  return "Agente activo";
}

function agentTitle(state: AgentState | null) {
  if (state?.status === "disabled")
    return "Desactivado permanentemente para este contacto";
  if (state?.status === "paused") return "Reactivar agente en este chat";
  return "Pausar agente en este chat";
}

export function InboxWelcome({
  conversationCount,
  unreadCount,
}: {
  conversationCount: number;
  unreadCount: number;
}) {
  return (
    <div className="welcome-panel">
      <div className="welcome-art">
        <div className="art-orbit orbit-one" />
        <div className="art-orbit orbit-two" />
        <div className="art-center">
          <span>dt</span>
          <Sparkles size={22} />
        </div>
        <div className="art-bubble bubble-one">Hola ✨</div>
        <div className="art-bubble bubble-two">
          <CheckCheck size={15} /> Entregado
        </div>
      </div>
      <p className="eyebrow">ATENCIÓN CON CARIÑO</p>
      <h2>
        Tus conversaciones,
        <br />
        <em>listas para continuar.</em>
      </h2>
      <p>
        Selecciona un chat de la bandeja y sigue la conversación desde aquí.
      </p>
      <div className="welcome-stats">
        <div>
          <strong>{conversationCount}</strong>
          <span>conversaciones</span>
        </div>
        <i />
        <div>
          <strong>{unreadCount}</strong>
          <span>por atender</span>
        </div>
      </div>
    </div>
  );
}
