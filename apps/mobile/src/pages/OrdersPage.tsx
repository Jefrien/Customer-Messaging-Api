import { ClipboardList } from 'lucide-react'
import type { CustomerOrder } from '../lib/api'
import { orderDate } from '../lib/presentation'

export type OrderView = 'pending' | 'registered'

interface OrdersPageProps {
  view: OrderView
  orders: CustomerOrder[]
  loading: boolean
  registeringOrderId: string | null
  onViewChange: (view: OrderView) => void
  onRegister: (order: CustomerOrder) => void
}

export function OrdersPage({
  view,
  orders,
  loading,
  registeringOrderId,
  onViewChange,
  onRegister,
}: OrdersPageProps) {
  return (
    <div className="orders-view">
      <header className="orders-header">
        <div>
          <span className="eyebrow">GESTIÓN DE PEDIDOS</span>
          <h1>Pedidos</h1>
          <p>
            Revisa los pedidos preparados por el agente y lleva el control de
            los registrados.
          </p>
        </div>
      </header>
      <div
        className="orders-tabs"
        role="tablist"
        aria-label="Estado de pedidos"
      >
        <button
          className={view === 'pending' ? 'active' : ''}
          onClick={() => onViewChange('pending')}
        >
          Pendientes
        </button>
        <button
          className={view === 'registered' ? 'active' : ''}
          onClick={() => onViewChange('registered')}
        >
          Registrados
        </button>
      </div>
      <div className="orders-list">
        {loading ? (
          <div className="orders-empty">Cargando pedidos…</div>
        ) : orders.length === 0 ? (
          <div className="orders-empty">
            <ClipboardList size={25} />
            <strong>
              {view === 'pending'
                ? 'No hay pedidos pendientes'
                : 'Aún no hay pedidos registrados'}
            </strong>
            <span>Los pedidos nuevos aparecerán aquí.</span>
          </div>
        ) : (
          orders.map((order) => (
            <article className="order-card" key={order.id}>
              <header>
                <div>
                  <span className="order-ref">{order.reference}</span>
                  <h2>{order.customerName}</h2>
                  <span className="order-phone">
                    {order.peerPhone || 'Sin número de teléfono'}
                  </span>
                </div>
                <span className={`order-status ${view}`}>
                  {view === 'pending' ? 'Pendiente' : 'Registrado'}
                </span>
              </header>
              <div className="order-summary">
                <span>{orderDate(order.requestedAt)}</span>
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
                    <strong>Q{item.lineTotal.toFixed(2)}</strong>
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
                  · <b>Total Q{order.total.toFixed(2)}</b>
                </span>
                {view === 'pending' && (
                  <button
                    disabled={registeringOrderId === order.id}
                    onClick={() => onRegister(order)}
                  >
                    {registeringOrderId === order.id
                      ? 'Guardando…'
                      : 'Pedido registrado'}
                  </button>
                )}
              </footer>
            </article>
          ))
        )}
      </div>
    </div>
  )
}
