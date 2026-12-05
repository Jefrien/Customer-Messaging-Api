import type { FormEvent, RefObject } from "react";
import { MessageCircle, Plus, Send, ShieldCheck, X } from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { AdminAssistantMessage } from "../../lib/api";

interface AgentTestDialogProps {
  messages: AdminAssistantMessage[];
  messagesRef: RefObject<HTMLDivElement | null>;
  draft: string;
  busy: boolean;
  error: string;
  onDraftChange: (value: string) => void;
  onSend: (event: FormEvent) => void;
  onNewChat: () => void;
  onClose: () => void;
}

export function AgentTestDialog(props: AgentTestDialogProps) {
  const {
    messages,
    messagesRef,
    draft,
    busy,
    error,
    onDraftChange,
    onSend,
    onNewChat,
    onClose,
  } = props;
  return (
    <div className="modal-backdrop agent-test-backdrop" onClick={onClose}>
      <section
        className="agent-test-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="agent-test-title"
        onClick={(event) => event.stopPropagation()}
      >
        <header>
          <div>
            <span className="eyebrow">SIMULACIÓN PRIVADA</span>
            <h2 id="agent-test-title">Probar agente</h2>
            <p>
              Usa la configuración que tienes ahora, incluso los cambios sin
              publicar.
            </p>
          </div>
          <div className="agent-test-actions">
            <button
              type="button"
              className="secondary-button"
              disabled={busy}
              onClick={onNewChat}
            >
              <Plus size={14} />
              Nuevo chat
            </button>
            <button
              type="button"
              className="icon-button"
              onClick={onClose}
              aria-label="Cerrar"
            >
              <X size={18} />
            </button>
          </div>
        </header>
        <div className="agent-test-safety">
          <ShieldCheck size={15} />
          <span>
            <b>Sin efectos reales.</b> Imágenes, pedidos, handoffs y
            herramientas personalizadas solo se simulan.
          </span>
        </div>
        <div
          className="agent-test-messages"
          ref={messagesRef}
          role="log"
          aria-live="polite"
        >
          {messages.length === 0 && (
            <div className="admin-chat-empty">
              <MessageCircle size={22} />
              <b>Prueba una conversación</b>
              <span>
                Escribe como si fueras un cliente. Esta sesión no aparece en
                WhatsApp ni se guarda en el CRM.
              </span>
            </div>
          )}
          {messages.map((message, index) => (
            <article
              className={`admin-chat-message ${message.role}`}
              key={`${message.role}-${index}`}
            >
              <span>{message.role === "user" ? "Cliente" : "Agente"}</span>
              <div className="admin-chat-message-body">
                {message.role === "assistant" ? (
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
              <i /> Generando respuesta…
            </div>
          )}
        </div>
        {error && (
          <div className="agent-test-error" role="alert">
            {error}
          </div>
        )}
        <form className="agent-test-form" onSubmit={onSend}>
          <textarea
            rows={2}
            maxLength={3000}
            value={draft}
            onChange={(event) => onDraftChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }}
            placeholder="Escribe un mensaje de prueba…"
            disabled={busy}
          />
          <button
            type="submit"
            className="primary-button"
            disabled={busy || !draft.trim()}
            aria-label="Enviar mensaje de prueba"
          >
            <Send size={16} />
          </button>
        </form>
      </section>
    </div>
  );
}
