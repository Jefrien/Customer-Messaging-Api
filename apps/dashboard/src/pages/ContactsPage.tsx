import { Pencil, Search, Users } from 'lucide-react'
import type { Conversation } from '../lib/api'
import { EmptyState } from '../components/EmptyState'
import { Button } from '../components/ui/Button'
import { initials, timeLabel } from '../lib/presentation'

interface ContactsPageProps {
  conversations: Conversation[]
  items: Conversation[]
  search: string
  onSearch: (value: string) => void
  onEdit: (conversation: Conversation) => void
  onToggleAgent: (conversation: Conversation) => void
}

export function ContactsPage({
  conversations,
  items,
  search,
  onSearch,
  onEdit,
  onToggleAgent,
}: ContactsPageProps) {
  return (
    <section className="page-workspace contacts-page">
      <header className="page-heading">
        <div>
          <span className="eyebrow">DIRECTORIO DEL CRM</span>
          <h1>Contactos</h1>
          <p>Administra los nombres y el acceso del agente por contacto.</p>
        </div>
        <div className="page-count">
          <Users size={17} />
          {conversations.length} contactos
        </div>
      </header>
      <label className="search-input contacts-search">
        <Search size={16} />
        <input
          placeholder="Buscar por nombre o teléfono"
          value={search}
          onChange={(event) => onSearch(event.target.value)}
        />
      </label>
      <div className="contact-table">
        <div className="table-head">
          <span>CONTACTO</span>
          <span>TELÉFONO / BSUID</span>
          <span>ÚLTIMO MENSAJE</span>
          <span>ESTADO</span>
          <span>AGENTE IA</span>
          <span />
        </div>
        {items.map((conversation, index) => (
          <div className="contact-row" key={conversation.id}>
            <div className="contact-table-person">
              <div className={`person-avatar tone-${index % 5}`}>
                {initials(conversation.displayName)}
              </div>
              <span>
                <b>{conversation.displayName}</b>
                <small>
                  {conversation.customName
                    ? 'Nombre personalizado'
                    : conversation.metaName
                      ? 'Nombre de WhatsApp'
                      : 'Sin nombre de perfil'}
                </small>
              </span>
            </div>
            <span className="table-secondary">
              {conversation.peerPhone || conversation.peerUserId || '—'}
            </span>
            <span className="table-secondary">
              {timeLabel(
                conversation.latestMessage.sentAt ??
                  conversation.latestMessage.receivedAt,
              )}
            </span>
            <span
              className={`contact-state ${conversation.unread ? 'new' : ''}`}
            >
              {conversation.unread ? 'Por atender' : 'Al día'}
            </span>
            <Button
              variant="secondary"
              className={`contact-agent-toggle ${conversation.agentStatus?.status === 'disabled' ? 'disabled' : ''}`}
              onClick={() => onToggleAgent(conversation)}
            >
              {conversation.agentStatus?.status === 'disabled'
                ? 'Bloqueado'
                : 'Activo'}
            </Button>
            <Button
              variant="secondary"
              className="table-edit"
              onClick={() => onEdit(conversation)}
            >
              <Pencil size={14} /> Editar
            </Button>
          </div>
        ))}
        {items.length === 0 && (
          <EmptyState
            icon={Users}
            title="No hay contactos"
            detail="Los contactos aparecen con sus conversaciones."
          />
        )}
      </div>
    </section>
  )
}
