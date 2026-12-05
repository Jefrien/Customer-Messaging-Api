import { useEffect, useState } from 'react'
import {
  Activity,
  Bot,
  CheckCircle2,
  Clock3,
  ShoppingBag,
  Users,
} from 'lucide-react'
import { api, type DashboardStats } from '../lib/api'

type RangeDays = 7 | 30 | 90

function formatDuration(seconds: number | null) {
  if (seconds === null) return '—'
  if (seconds < 60) return `${seconds} s`
  const minutes = Math.floor(seconds / 60)
  const remainingSeconds = seconds % 60
  if (minutes < 60)
    return remainingSeconds
      ? `${minutes} min ${remainingSeconds} s`
      : `${minutes} min`
  const hours = Math.floor(minutes / 60)
  return `${hours} h ${minutes % 60} min`
}

function MetricCard({
  icon: Icon,
  label,
  value,
  detail,
}: {
  icon: typeof Activity
  label: string
  value: string | number
  detail: string
}) {
  return (
    <article className="stats-card">
      <span className="stats-card-icon">
        <Icon size={18} />
      </span>
      <span className="stats-card-label">{label}</span>
      <strong>{value}</strong>
      <small>{detail}</small>
    </article>
  )
}

export default function DashboardPage() {
  const [days, setDays] = useState<RangeDays>(30)
  const [stats, setStats] = useState<DashboardStats | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    api
      .dashboardStats(days)
      .then((result) => {
        if (active) setStats(result)
      })
      .catch((reason: unknown) => {
        if (active)
          setError(
            reason instanceof Error
              ? reason.message
              : 'No se pudieron cargar las estadísticas',
          )
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [days])

  const pipelineRows =
    stats != null
      ? ([
          ['En conversación', stats.pipeline.IN_PROGRESS],
          ['Cotización enviada', stats.pipeline.QUOTED],
          ['Esperando respuesta', stats.pipeline.WAITING_CUSTOMER],
          ['Pedido en borrador', stats.pipeline.ORDER_DRAFT],
          ['Registrado', stats.pipeline.WON],
          ['No concretado', stats.pipeline.LOST],
          ['Personal / familiar', stats.pipeline.PERSONAL],
        ] as const)
      : []
  const maxPipelineCount = Math.max(
    1,
    ...pipelineRows.map(([, value]) => value),
  )

  return (
    <section className="page-workspace stats-page">
      <header className="page-heading">
        <div>
          <span className="eyebrow">RESUMEN DEL NEGOCIO</span>
          <h1>Inicio</h1>
          <p>Actividad de conversaciones, respuestas y oportunidades.</p>
        </div>
        <label className="stats-range">
          Período
          <select
            value={days}
            onChange={(event) =>
              setDays(Number(event.target.value) as RangeDays)
            }
          >
            <option value={7}>Últimos 7 días</option>
            <option value={30}>Últimos 30 días</option>
            <option value={90}>Últimos 90 días</option>
          </select>
        </label>
      </header>
      {error && (
        <div className="stats-error" role="alert">
          {error}
        </div>
      )}
      {loading && stats == null ? (
        <div className="page-loading">Cargando estadísticas…</div>
      ) : (
        stats != null && (
          <>
            <div className="stats-grid">
              <MetricCard
                icon={Users}
                label="Conversaciones"
                value={stats.conversations}
                detail={`${stats.messages.incoming} mensajes de clientes`}
              />
              <MetricCard
                icon={Bot}
                label="Respuesta promedio de IA"
                value={formatDuration(stats.responseTime.agentAverageSeconds)}
                detail={`${stats.messages.agent} respuestas medidas`}
              />
              <MetricCard
                icon={Activity}
                label="Respuesta promedio del equipo"
                value={formatDuration(stats.responseTime.humanAverageSeconds)}
                detail={`${stats.messages.human} respuestas medidas`}
              />
              <MetricCard
                icon={CheckCircle2}
                label="Pedidos registrados"
                value={stats.orders.registered}
                detail={`${stats.orders.PLACED} aceptados en el CRM`}
              />
            </div>
            <div className="stats-panels">
              <section className="stats-panel">
                <header>
                  <div>
                    <span className="eyebrow">SEGUIMIENTO</span>
                    <h2>Pipeline</h2>
                  </div>
                  <span className="stats-total">
                    <Activity size={15} />
                    {pipelineRows.reduce(
                      (total, [, value]) => total + value,
                      0,
                    )}
                  </span>
                </header>
                <div className="stats-pipeline-list">
                  {pipelineRows.map(([label, value]) => (
                    <div className="stats-pipeline-row" key={label}>
                      <span>{label}</span>
                      <div className="stats-bar-track">
                        <i
                          style={{
                            width: `${Math.max(value ? 5 : 0, (value / maxPipelineCount) * 100)}%`,
                          }}
                        />
                      </div>
                      <b>{value}</b>
                    </div>
                  ))}
                </div>
                <footer>
                  Etapas actuales; este conteo no cambia con el período
                  seleccionado. Las conversaciones personales se incluyen
                  aparte.
                </footer>
              </section>
              <section className="stats-panel">
                <header>
                  <div>
                    <span className="eyebrow">PEDIDOS</span>
                    <h2>Estado de pedidos</h2>
                  </div>
                  <span className="stats-total">
                    <ShoppingBag size={15} />
                    {stats.orders.PLACED +
                      stats.orders.PENDING_PAYMENT +
                      stats.orders.NEEDS_HUMAN +
                      stats.orders.CANCELLED}
                  </span>
                </header>
                <div className="stats-order-list">
                  <div>
                    <span>Registrados por el equipo</span>
                    <b>{stats.orders.registered}</b>
                  </div>
                  <div>
                    <span>Aceptados</span>
                    <b>{stats.orders.PLACED}</b>
                  </div>
                  <div>
                    <span>Pendientes de anticipo</span>
                    <b>{stats.orders.PENDING_PAYMENT}</b>
                  </div>
                  <div>
                    <span>Requieren revisión</span>
                    <b>{stats.orders.NEEDS_HUMAN}</b>
                  </div>
                  <div>
                    <span>Cancelados</span>
                    <b>{stats.orders.CANCELLED}</b>
                  </div>
                  <div>
                    <span>Oportunidades no concretadas</span>
                    <b>{stats.orders.lostOpportunities}</b>
                  </div>
                </div>
                <footer>
                  <Clock3 size={13} /> Rangos calculados sobre los últimos{' '}
                  {days} días.
                </footer>
              </section>
            </div>
          </>
        )
      )}
    </section>
  )
}
