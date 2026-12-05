import {
  ClipboardList,
  Columns3,
  Headset,
  Menu,
  MoreHorizontal,
  Search,
  Settings2,
} from 'lucide-react'
import type { Conversation } from '../lib/api'
import type { StaffUser } from '../pages/LoginPage'
import type { WorkspaceView } from '../types'
import { Button } from './ui/button'
import { formatTime, initials, messageText } from '../lib/presentation'

type ConversationFilter = 'all' | 'agent' | 'human'

interface ConversationSidebarProps {
  user: StaffUser
  conversations: Conversation[]
  items: Conversation[]
  selectedId: string | null
  workspaceView: WorkspaceView
  search: string
  filter: ConversationFilter
  onSearch: (value: string) => void
  onFilter: (value: ConversationFilter) => void
  onNavigate: (view: WorkspaceView) => void
  onSelect: (id: string) => void
  onRefresh: () => void
  onAdmin: () => void
  onLogout: () => void
}

export function ConversationSidebar(props: ConversationSidebarProps) {
  const {
    user,
    conversations,
    items,
    selectedId,
    workspaceView,
    search,
    filter,
    onSearch,
    onFilter,
    onNavigate,
    onSelect,
    onRefresh,
    onAdmin,
    onLogout,
  } = props
  return (
    <aside className="sidebar">
      <header className="sidebar-head">
        <div className="brand-lockup">
          <div className="brand-mark">
            <span>dt</span>
            <i />
          </div>
          <div>
            <strong>
              dulce<span>·</span>CRM
            </strong>
            <small>Customer Messaging</small>
          </div>
        </div>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Administración"
          onClick={onAdmin}
        >
          <Settings2 size={19} />
        </Button>
      </header>
      <div className="inbox-title">
        <div className="inbox-title-main">
          <span className="support-icon">
            <Headset size={17} strokeWidth={1.8} />
          </span>
          <div>
            <span className="eyebrow">TU EQUIPO</span>
            <h1>Bandeja</h1>
          </div>
        </div>
        <div className="online-badge">
          <i /> En línea
        </div>
      </div>
      <div className="workspace-switch">
        <button
          className={workspaceView === 'inbox' ? 'active' : ''}
          onClick={() => onNavigate('inbox')}
        >
          <Menu size={15} /> Bandeja
        </button>
        <button
          className={workspaceView === 'orders' ? 'active' : ''}
          onClick={() => onNavigate('orders')}
        >
          <ClipboardList size={15} /> Pedidos
        </button>
        <button
          className={workspaceView === 'pipeline' ? 'active' : ''}
          onClick={() => onNavigate('pipeline')}
        >
          <Columns3 size={15} /> Pipeline
        </button>
      </div>
      <div className="search-box">
        <Search size={17} />
        <input
          placeholder="Buscar conversaciones"
          value={search}
          onChange={(event) => onSearch(event.target.value)}
        />
        <kbd>⌘ K</kbd>
      </div>
      <div
        className="filter-tabs"
        role="tablist"
        aria-label="Filtro de conversación"
      >
        <button
          className={filter === 'all' ? 'active' : ''}
          onClick={() => onFilter('all')}
        >
          Todos <b>{conversations.length}</b>
        </button>
        <button
          className={filter === 'agent' ? 'active' : ''}
          onClick={() => onFilter('agent')}
        >
          Agente
        </button>
        <button
          className={filter === 'human' ? 'active' : ''}
          onClick={() => onFilter('human')}
        >
          Equipo
        </button>
      </div>
      <div className="list-heading">
        <span>RECIENTES</span>
        <button onClick={onRefresh} title="Actualizar">
          <MoreHorizontal size={18} />
        </button>
      </div>
      <div className="conversation-list">
        {items.length === 0 ? (
          <div className="empty-list">
            <div className="empty-icon">
              <Search size={20} />
            </div>
            <strong>
              {search ? 'Sin resultados' : 'Tu bandeja está tranquila'}
            </strong>
            <span>
              {search
                ? 'Prueba con otro nombre o mensaje.'
                : 'Cuando llegue un mensaje nuevo, aparecerá aquí.'}
            </span>
          </div>
        ) : (
          items.map((item, index) => {
            const name =
              item.displayName ||
              item.peerPhone ||
              item.peerUserId ||
              'Contacto'
            const active = selectedId === item.id
            return (
              <button
                key={item.id}
                className={`conversation-row ${active ? 'selected' : ''}`}
                onClick={() => onSelect(item.id)}
              >
                <div className={`avatar avatar-${index % 5}`}>
                  {initials(name)}
                  <i className="avatar-presence" />
                </div>
                <div className="row-content">
                  <div className="row-title">
                    <strong>{name}</strong>
                    <time>
                      {formatTime(
                        item.latestMessage.sentAt ??
                          item.latestMessage.receivedAt,
                      )}
                    </time>
                  </div>
                  <div className="row-preview">
                    <span>{messageText(item.latestMessage)}</span>
                    {item.unread && <i className="unread-dot" />}
                  </div>
                  <div className="row-meta">
                    <span
                      className={`origin-tag ${item.agentStatus?.status === 'enabled' ? 'incoming' : ''}`}
                    >
                      {item.agentStatus?.status === 'disabled'
                        ? 'IA DESACTIVADA'
                        : item.agentStatus?.status === 'paused'
                          ? 'EQUIPO'
                          : 'AGENTE'}
                    </span>
                    <span>{item.latestMessage.type}</span>
                  </div>
                </div>
              </button>
            )
          })
        )}
      </div>
      <footer className="sidebar-foot">
        <div className="user-avatar">{initials(user.email)}</div>
        <div className="user-details">
          <strong>{user.email.split('@')[0]}</strong>
          <span>Administrador</span>
        </div>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Cerrar sesión"
          onClick={onLogout}
        >
          <Menu size={18} />
        </Button>
      </footer>
    </aside>
  )
}
