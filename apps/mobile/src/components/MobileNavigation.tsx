import { ClipboardList, Columns3, Menu, Settings2 } from 'lucide-react'
import type { WorkspaceView } from '../types'
import { initials } from '../lib/presentation'

interface MobileNavigationProps {
  view: WorkspaceView
  email: string
  onNavigate: (view: WorkspaceView) => void
  onOpenSettings: () => void
}

export function MobileNavigation({
  view,
  email,
  onNavigate,
  onOpenSettings,
}: MobileNavigationProps) {
  return (
    <nav className="mobile-nav" aria-label="Navegación principal">
      <button
        className={view === 'inbox' ? 'active' : ''}
        onClick={() => onNavigate('inbox')}
      >
        <Menu size={18} />
        Bandeja
      </button>
      <button
        className={view === 'orders' ? 'active' : ''}
        onClick={() => onNavigate('orders')}
      >
        <ClipboardList size={18} />
        Pedidos
      </button>
      <button
        className={view === 'pipeline' ? 'active' : ''}
        onClick={() => onNavigate('pipeline')}
      >
        <Columns3 size={18} />
        Pipeline
      </button>
      <button onClick={onOpenSettings}>
        <Settings2 size={18} />
        Ajustes
      </button>
      <div className="mobile-user">{initials(email)}</div>
    </nav>
  )
}
