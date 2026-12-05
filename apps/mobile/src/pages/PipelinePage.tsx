import { useMemo, useState } from 'react'
import { Trash2 } from 'lucide-react'
import type {
  PipelineCard,
  PipelineLostReason,
  PipelineStage,
} from '../lib/api'
import { messageText } from '../lib/presentation'
import { lostReasons, stages } from '../lib/pipeline-metadata'
export { lostReasons, stages } from '../lib/pipeline-metadata'

type StatusFilter = 'active' | 'lost' | 'won' | 'personal' | 'all'
type PeriodFilter = '1' | '7' | '30' | 'all'

const activeStages: PipelineStage[] = [
  'IN_PROGRESS',
  'QUOTED',
  'WAITING_CUSTOMER',
  'ORDER_DRAFT',
]

interface PipelinePageProps {
  items: PipelineCard[]
  loading: boolean
  hasMore: boolean
  onOpen: (item: PipelineCard) => void
  onMove: (
    id: string,
    stage: PipelineStage,
    reason?: PipelineLostReason | null,
  ) => void
  onLose: (item: PipelineCard) => void
  onDelete: (item: PipelineCard) => void
}

export function PipelinePage({
  items,
  loading,
  hasMore,
  onOpen,
  onMove,
  onLose,
  onDelete,
}: PipelinePageProps) {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('active')
  const [periodFilter, setPeriodFilter] = useState<PeriodFilter>('7')
  const visibleItems = useMemo(() => {
    const cutoff =
      periodFilter === 'all'
        ? 0
        : Date.now() - Number(periodFilter) * 24 * 60 * 60 * 1000
    return items
      .filter((item) => {
        if (item.stage === 'NEW') return false
        if (
          statusFilter === 'personal'
            ? item.stage !== 'PERSONAL'
            : item.stage === 'PERSONAL'
        )
          return false
        if (statusFilter === 'active' && !activeStages.includes(item.stage))
          return false
        if (statusFilter === 'lost' && item.stage !== 'LOST') return false
        if (statusFilter === 'won' && item.stage !== 'WON') return false
        return cutoff === 0 || Date.parse(item.updatedAt) >= cutoff
      })
      .sort(
        (a, b) => Date.parse(b.lastActivityAt) - Date.parse(a.lastActivityAt),
      )
  }, [items, statusFilter, periodFilter])
  const visibleStages =
    statusFilter === 'active'
      ? stages.filter((stage) => activeStages.includes(stage.id))
      : statusFilter === 'lost'
        ? stages.filter((stage) => stage.id === 'LOST')
        : statusFilter === 'won'
          ? stages.filter((stage) => stage.id === 'WON')
          : statusFilter === 'personal'
            ? stages.filter((stage) => stage.id === 'PERSONAL')
            : stages.filter((stage) => stage.id !== 'PERSONAL')

  return (
    <section className="pipeline-view">
      <header className="orders-header">
        <div>
          <span className="eyebrow">SEGUIMIENTO COMERCIAL</span>
          <h1>Pipeline</h1>
          <p>Oportunidades que ya están en atención.</p>
        </div>
      </header>
      <div className="pipeline-toolbar-mobile">
        <div
          className="pipeline-view-tabs"
          role="tablist"
          aria-label="Tipo de oportunidades"
        >
          {(
            [
              ['active', 'Activas'],
              ['lost', 'Perdidas'],
              ['won', 'Ganadas'],
              ['personal', 'Personal'],
              ['all', 'Todas'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              className={statusFilter === key ? 'active' : ''}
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
              setPeriodFilter(event.target.value as PeriodFilter)
            }
          >
            <option value="1">Hoy</option>
            <option value="7">7 días</option>
            <option value="30">30 días</option>
            <option value="all">Todo</option>
          </select>
        </label>
      </div>
      {hasMore && (
        <p className="pipeline-limit-note">
          Mostrando hasta 500 conversaciones recientes.
        </p>
      )}
      {loading ? (
        <div className="orders-empty">Cargando pipeline…</div>
      ) : (
        <div className="pipeline-mobile-columns">
          {visibleStages.map((stage) => {
            const cards = visibleItems.filter((item) => item.stage === stage.id)
            return (
              <section className="pipeline-mobile-column" key={stage.id}>
                <header>
                  <b>{stage.label}</b>
                  <span>{cards.length}</span>
                </header>
                {cards.map((card) => (
                  <article className="pipeline-mobile-card" key={card.id}>
                    <button onClick={() => onOpen(card)}>
                      <b>{card.displayName}</b>
                      <span>
                        {card.peerPhone || card.peerUserId || 'WhatsApp'}
                      </span>
                      <small>{messageText(card.latestMessage)}</small>
                    </button>
                    {card.stage === 'LOST' && card.lostReason && (
                      <small className="pipeline-lost-reason">
                        {
                          lostReasons.find(
                            (reason) => reason.id === card.lostReason,
                          )?.label
                        }
                      </small>
                    )}
                    <div className="pipeline-mobile-card-actions">
                      <select
                        value={card.stage}
                        aria-label={`Etapa de ${card.displayName}`}
                        onChange={(event) => {
                          const next = event.target.value as PipelineStage
                          if (next === 'LOST') onLose(card)
                          else onMove(card.id, next)
                        }}
                      >
                        {stages
                          .filter(
                            (item) =>
                              item.id !== 'LOST' || card.stage === 'LOST',
                          )
                          .map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.label}
                            </option>
                          ))}
                      </select>
                      <button
                        type="button"
                        title="Quitar del pipeline"
                        aria-label={`Quitar a ${card.displayName} del pipeline`}
                        onClick={() => onDelete(card)}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </article>
                ))}
                {cards.length === 0 && <small>Sin oportunidades</small>}
              </section>
            )
          })}
        </div>
      )}
    </section>
  )
}
