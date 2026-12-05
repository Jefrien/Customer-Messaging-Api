import { Activity, X } from "lucide-react";
import type { AgentTraceEvent } from "../../lib/api";

interface AgentTraceDialogProps {
  contactName: string;
  conversationId: string;
  events: AgentTraceEvent[];
  cursor: string | null;
  loading: boolean;
  error: string;
  errorsOnly: boolean;
  onErrorsOnlyChange: (value: boolean) => void;
  onRefresh: (id: string, initial?: boolean) => void;
  onLoadOlder: () => void;
  onClose: () => void;
}

export function AgentTraceDialog(props: AgentTraceDialogProps) {
  const {
    contactName,
    conversationId,
    events,
    cursor,
    loading,
    error,
    errorsOnly,
    onErrorsOnlyChange,
    onRefresh,
    onLoadOlder,
    onClose,
  } = props;
  const visibleEvents = events.filter(
    (item) => !errorsOnly || item.level === "ERROR" || item.level === "WARNING",
  );

  return (
    <div className="agent-trace-backdrop" onClick={onClose}>
      <aside
        className="agent-trace-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="agent-trace-title"
        onClick={(event) => event.stopPropagation()}
      >
        <header>
          <div>
            <span className="eyebrow">REGISTRO INTERNO · {contactName}</span>
            <h2 id="agent-trace-title">Actividad del agente</h2>
            <p>
              Herramientas, resultados y errores por mensaje. No guarda el
              contenido completo del chat.
            </p>
          </div>
          <button
            className="icon-button"
            onClick={onClose}
            aria-label="Cerrar actividad"
          >
            <X size={18} />
          </button>
        </header>
        <div className="agent-trace-toolbar">
          <span>
            <Activity size={14} />
            {events.length} eventos recientes
          </span>
          <button
            className={errorsOnly ? "active" : ""}
            onClick={() => onErrorsOnlyChange(!errorsOnly)}
          >
            {errorsOnly ? "Ver todos" : "Solo errores"}
          </button>
        </div>
        {error && <div className="agent-trace-error">{error}</div>}
        <div className="agent-trace-list">
          {cursor && (
            <button
              className="agent-trace-older"
              disabled={loading}
              onClick={onLoadOlder}
            >
              {loading ? "Cargando…" : "Cargar actividad anterior"}
            </button>
          )}
          {loading && events.length === 0 ? (
            <div className="agent-trace-empty">Cargando actividad…</div>
          ) : (
            visibleEvents.map((item) => (
              <article
                className={`agent-trace-event ${item.level.toLowerCase()}`}
                key={item.id}
              >
                <div className="agent-trace-marker">
                  <i />
                </div>
                <div className="agent-trace-content">
                  <div className="agent-trace-event-head">
                    <b>{item.summary}</b>
                    <time>
                      {new Date(item.createdAt).toLocaleString("es-GT", {
                        dateStyle: "short",
                        timeStyle: "medium",
                      })}
                    </time>
                  </div>
                  <span className="agent-trace-meta">
                    {item.event}
                    {item.jobId ? ` · mensaje ${item.jobId}` : ""}
                  </span>
                  {item.details && (
                    <details>
                      <summary>Ver detalles</summary>
                      <pre>{JSON.stringify(item.details, null, 2)}</pre>
                    </details>
                  )}
                </div>
              </article>
            ))
          )}
          {events.length === 0 && !loading && !error && (
            <div className="agent-trace-empty">
              Aún no hay eventos del agente en esta conversación.
            </div>
          )}
        </div>
        <footer>
          <button
            className="secondary-button"
            onClick={() => onRefresh(conversationId, true)}
            disabled={loading}
          >
            Actualizar actividad
          </button>
        </footer>
      </aside>
    </div>
  );
}
