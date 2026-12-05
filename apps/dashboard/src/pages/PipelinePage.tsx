import { useState } from "react";
import { Columns3, Trash2 } from "lucide-react";
import type { PipelineCard, PipelineStage } from "../lib/api";
import { pipelineLostReasons, pipelineStages } from "../lib/pipeline-metadata";
export { pipelineLostReasons, pipelineStages } from "../lib/pipeline-metadata";
import { messageText, timeLabel } from "../lib/presentation";
export { InternalActivity } from "../components/InternalActivity";

type PipelineStatusFilter = "active" | "lost" | "won" | "personal" | "all";
type PipelinePeriodFilter = "1" | "7" | "30" | "all";
const activePipelineStages: PipelineStage[] = [
  "IN_PROGRESS",
  "QUOTED",
  "WAITING_CUSTOMER",
  "ORDER_DRAFT",
];
export function PipelineBoard({
  items,
  loading,
  onOpen,
  onMove,
  onLose,
  onDelete,
  hasMore,
}: {
  items: PipelineCard[];
  loading: boolean;
  onOpen: (item: PipelineCard) => void;
  onMove: (id: string, stage: PipelineStage) => void;
  onLose: (item: PipelineCard) => void;
  onDelete: (item: PipelineCard) => void;
  hasMore: boolean;
}) {
  const [statusFilter, setStatusFilter] =
    useState<PipelineStatusFilter>("active");
  const [periodFilter, setPeriodFilter] = useState<PipelinePeriodFilter>("7");
  const cutoff =
    periodFilter === "all"
      ? 0
      : Date.now() - Number(periodFilter) * 24 * 60 * 60 * 1000;
  const filteredItems = items
    .filter((item) => {
      if (item.stage === "NEW") return false;
      if (
        statusFilter === "personal"
          ? item.stage !== "PERSONAL"
          : item.stage === "PERSONAL"
      )
        return false;
      if (
        statusFilter === "active" &&
        !activePipelineStages.includes(item.stage)
      )
        return false;
      if (statusFilter === "lost" && item.stage !== "LOST") return false;
      if (statusFilter === "won" && item.stage !== "WON") return false;
      return cutoff === 0 || Date.parse(item.lastActivityAt) >= cutoff;
    })
    .sort(
      (a, b) => Date.parse(b.lastActivityAt) - Date.parse(a.lastActivityAt),
    );
  const visibleStages =
    statusFilter === "active"
      ? pipelineStages.filter((stage) =>
          activePipelineStages.includes(stage.id),
        )
      : statusFilter === "lost"
        ? pipelineStages.filter((stage) => stage.id === "LOST")
        : statusFilter === "won"
          ? pipelineStages.filter((stage) => stage.id === "WON")
          : statusFilter === "personal"
            ? pipelineStages.filter((stage) => stage.id === "PERSONAL")
            : pipelineStages.filter((stage) => stage.id !== "PERSONAL");
  return (
    <section className="page-workspace pipeline-page">
      <header className="page-heading">
        <div>
          <span className="eyebrow">SEGUIMIENTO COMERCIAL</span>
          <h1>Pipeline</h1>
          <p>
            Oportunidades en las que el agente o el equipo ya están trabajando.
          </p>
        </div>
        <div className="page-count">
          <Columns3 size={17} />
          {filteredItems.length} oportunidades
        </div>
      </header>
      <div className="pipeline-toolbar">
        <div
          className="pipeline-view-tabs"
          role="tablist"
          aria-label="Tipo de oportunidades"
        >
          {(
            [
              ["active", "Activas"],
              ["lost", "Perdidas"],
              ["won", "Ganadas"],
              ["personal", "Personal"],
              ["all", "Todas"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              className={statusFilter === key ? "active" : ""}
              onClick={() => setStatusFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>
        <label>
          Actividad
          <select
            value={periodFilter}
            onChange={(event) =>
              setPeriodFilter(event.target.value as PipelinePeriodFilter)
            }
          >
            <option value="1">Hoy</option>
            <option value="7">Últimos 7 días</option>
            <option value="30">Últimos 30 días</option>
            <option value="all">Todo el historial</option>
          </select>
        </label>
      </div>
      {hasMore && (
        <p className="pipeline-limit-note">
          Se muestran las 500 conversaciones más recientes. Usa el período para
          acotar la vista.
        </p>
      )}
      {loading ? (
        <div className="page-loading">Cargando pipeline…</div>
      ) : (
        <div className="pipeline-columns">
          {visibleStages.map((stage) => {
            const cards = filteredItems.filter(
              (item) => item.stage === stage.id,
            );
            return (
              <section className="pipeline-column" key={stage.id}>
                <header>
                  <h2>{stage.label}</h2>
                  <span>{cards.length}</span>
                </header>
                <div className="pipeline-cards">
                  {cards.map((item) => (
                    <article className="pipeline-card" key={item.id}>
                      <button
                        className="pipeline-card-main"
                        onClick={() => onOpen(item)}
                      >
                        <b>{item.displayName}</b>
                        <span>
                          {item.peerPhone || item.peerUserId || "WhatsApp"}
                        </span>
                        <small>
                          {messageText(item.latestMessage)} ·{" "}
                          {timeLabel(
                            item.latestMessage.sentAt ??
                              item.latestMessage.receivedAt,
                          )}
                        </small>
                      </button>
                      {item.stage === "LOST" && item.lostReason && (
                        <span className="pipeline-lost-reason">
                          {pipelineLostReasons.find(
                            (reason) => reason.id === item.lostReason,
                          )?.label ?? "Otro motivo"}
                        </span>
                      )}
                      <div className="pipeline-card-actions">
                        <select
                          value={item.stage}
                          aria-label={`Etapa de ${item.displayName}`}
                          onChange={(event) => {
                            const next = event.target.value as PipelineStage;
                            if (next === "LOST") onLose(item);
                            else onMove(item.id, next);
                          }}
                        >
                          {pipelineStages
                            .filter(
                              (option) =>
                                option.id !== "LOST" || item.stage === "LOST",
                            )
                            .map((option) => (
                              <option key={option.id} value={option.id}>
                                {option.label}
                              </option>
                            ))}
                        </select>
                        {item.stage !== "LOST" &&
                          item.stage !== "WON" &&
                          item.stage !== "PERSONAL" && (
                            <button onClick={() => onLose(item)}>
                              Marcar perdido
                            </button>
                          )}
                        <button
                          className="pipeline-remove-button"
                          onClick={() => onDelete(item)}
                          title="Quitar del pipeline"
                          aria-label={`Quitar a ${item.displayName} del pipeline`}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
                {cards.length === 0 && (
                  <p className="pipeline-column-empty">Sin oportunidades</p>
                )}
              </section>
            );
          })}
        </div>
      )}
    </section>
  );
}
