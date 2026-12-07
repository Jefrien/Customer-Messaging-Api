import type { ComponentType } from 'react'
import {
  Activity,
  ClipboardList,
  Columns3,
  Inbox,
  LogOut,
  Megaphone,
  Package,
  Settings2,
  Users,
  WandSparkles,
} from 'lucide-react'
import { Button } from './ui/Button'
import { initials } from '../lib/presentation'

export type DashboardSection =
  | 'dashboard'
  | 'inbox'
  | 'contacts'
  | 'orders'
  | 'pipeline'
  | 'campaigns'
  | 'menu'
  | 'agent'
  | 'settings'

interface NavigationItem {
  key: DashboardSection
  label: string
  icon: ComponentType<{ size?: number }>
  count?: number
}

interface DashboardNavigationProps {
  page: DashboardSection
  userEmail: string
  unreadCount: number
  contactCount: number
  onNavigate: (page: DashboardSection) => void
  onLogout: () => void
}

const navigationItems: NavigationItem[] = [
  { key: 'dashboard', label: 'Inicio', icon: Activity },
  { key: 'inbox', label: 'Bandeja', icon: Inbox },
  { key: 'contacts', label: 'Contactos', icon: Users },
  { key: 'orders', label: 'Pedidos', icon: ClipboardList },
  { key: 'pipeline', label: 'Pipeline', icon: Columns3 },
  { key: 'campaigns', label: 'Campañas', icon: Megaphone },
  { key: 'menu', label: 'Productos', icon: Package },
  { key: 'agent', label: 'Agente', icon: WandSparkles },
  { key: 'settings', label: 'Ajustes', icon: Settings2 },
]

export function DashboardNavigation({
  page,
  userEmail,
  unreadCount,
  contactCount,
  onNavigate,
  onLogout,
}: DashboardNavigationProps) {
  const countFor = (key: DashboardSection) =>
    key === 'inbox' ? unreadCount : key === 'contacts' ? contactCount : 0
  const navigate = (key: DashboardSection) => onNavigate(key)

  return (
    <>
      <aside className="rail">
        <div className="rail-brand">
          <div className="brand-symbol">
            dt
            <span />
          </div>
          <div>
            <b>
              dulce<span>·</span>CRM
            </b>
            <small>CONTROL ROOM</small>
          </div>
        </div>
        <div className="rail-label">ESPACIO DE TRABAJO</div>
        <nav className="primary-nav" aria-label="Navegación principal">
          {navigationItems.map(({ key, label, icon: Icon }) => {
            const count = countFor(key)
            return (
              <button
                key={key}
                className={page === key ? 'active' : ''}
                onClick={() => navigate(key)}
              >
                <Icon size={17} />
                <span>{label}</span>
                {count > 0 ? <i>{count > 99 ? '99+' : count}</i> : null}
              </button>
            )
          })}
        </nav>
        <div className="rail-spacer" />
        <div className="rail-status">
          <span className="status-light" />
          <span>API conectada</span>
          <Activity size={14} />
        </div>
        <div className="rail-user">
          <div className="user-badge">{initials(userEmail)}</div>
          <div className="rail-user-copy">
            <strong>{userEmail.split('@')[0]}</strong>
            <span>Administrador</span>
          </div>
          <Button
            variant="icon"
            onClick={onLogout}
            aria-label="Cerrar sesión"
            title="Cerrar sesión"
          >
            <LogOut size={16} />
          </Button>
        </div>
      </aside>
      <nav className="mobile-tabs" aria-label="Navegación móvil">
        {navigationItems
          .filter(({ key }) => key !== 'dashboard')
          .map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              className={page === key ? 'active' : ''}
              onClick={() => navigate(key)}
            >
              <Icon size={17} />
              {label}
            </button>
          ))}
      </nav>
    </>
  )
}
