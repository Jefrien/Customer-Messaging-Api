import { ClipboardList, Clock3 } from 'lucide-react'
import type { CustomerOrder } from '../lib/api'
import { EmptyState } from '../components/EmptyState'
import { Button } from '../components/ui/Button'

export type OrderView = 'pending' | 'registered'

interface OrdersPageProps {
  view: OrderView
  orders: CustomerOrder[]
  loading: boolean
  registeringId: string | null
  onChangeView: (view: OrderView) => void
  onRegister: (order: CustomerOrder) => void
}

export function OrdersPage({
  view,
  orders,
  loading,
  registeringId,
  onChangeView,
  onRegister,
}: OrdersPageProps) {
  return (
    <section className="page-workspace orders-page">
      <header className="page-heading">
        <div>
          <span className="eyebrow">SEGUIMIENTO</span>
          <h1>Pedidos</h1>
          <p>
            Revisa los pedidos guardados por el agente y márcalos cuando estén
            registrados.
          </p>
        </div>
        <div className="page-count">
          <ClipboardList size={17} />
          {orders.length} {view === 'pending' ? 'pendientes' : 'registrados'}
        </div>
      </header>
      <div className="orders-tabs">
        <button
          className={view === 'pending' ? 'active' : ''}
          onClick={() => onChangeView('pending')}
        >
          Pendientes
        </button>
        <button
          className={view === 'registered' ? 'active' : ''}
          onClick={() => onChangeView('registered')}
        >
          Registrados
        </button>
      </div>
      {loading ? (
        <div className="page-loading">Cargando pedidos…</div>
      ) : orders.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title={
            view === 'pending'
              ? 'No hay pedidos pendientes'
              : 'Aún no hay pedidos registrados'
          }
          detail="Los nuevos pedidos aparecerán aquí."
        />
      ) : (
        <div className="orders-grid">
          {orders.map((order) => (
            <article className="order-card" key={order.id}>
              <header>
                <div>
                  <span className="order-ref">{order.reference}</span>
                  <h2>{order.customerName}</h2>
                  <span>{order.peerPhone || 'Sin número de teléfono'}</span>
                </div>
                <span className={`order-label ${view}`}>
                  {view === 'pending' ? 'Pendiente' : 'Registrado'}
                </span>
              </header>
              <div className="order-meta">
                <span>
                  <Clock3 size={13} />
                  {new Date(order.requestedAt).toLocaleString('es-GT', {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                </span>
                <span>
                  {order.fulfillment === 'delivery'
                    ? 'Entrega'
                    : 'Recoger en local'}
                </span>
              </div>
              <ul>
                {order.items.map((item) => (
                  <li key={item.id}>
                    <span>
                      <b>{item.quantity}×</b> {item.name}
                    </span>
                    <strong>Q{item.lineTotal}</strong>
                  </li>
                ))}
              </ul>
              {order.deliveryAddress && (
                <p className="order-note">
                  <b>Dirección:</b> {order.deliveryAddress}
                </p>
              )}
              {order.customerNotes && (
                <p className="order-note">
                  <b>Notas:</b> {order.customerNotes}
                </p>
              )}
              <footer>
                <span>
                  {order.paymentStatus === 'PENDING'
                    ? 'Pago pendiente'
                    : order.paymentStatus === 'VERIFIED'
                      ? 'Pago verificado'
                      : 'Pago opcional'}{' '}
                  · <b>Q{order.total}</b>
                </span>
                {view === 'pending' && (
                  <Button
                    variant="primary"
                    disabled={registeringId === order.id}
                    onClick={() => onRegister(order)}
                  >
                    {registeringId === order.id
                      ? 'Guardando…'
                      : 'Pedido registrado'}
                  </Button>
                )}
              </footer>
            </article>
          ))}
        </div>
      )}
    </section>
  )
}
