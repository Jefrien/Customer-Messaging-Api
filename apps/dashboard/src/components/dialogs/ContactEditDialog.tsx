import type { FormEvent } from 'react'
import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { api, type Conversation, type MarketingConsent } from '../../lib/api'

interface ContactEditDialogProps {
  conversation: Conversation
  name: string
  saving: boolean
  onNameChange: (name: string) => void
  onSave: (event: FormEvent) => void
  onClose: () => void
}

export function ContactEditDialog({
  conversation,
  name,
  saving,
  onNameChange,
  onSave,
  onClose,
}: ContactEditDialogProps) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <section
        className="contact-modal"
        role="dialog"
        aria-modal="true"
        onClick={(event) => event.stopPropagation()}
      >
        <header>
          <div>
            <span className="eyebrow">CONTACTO</span>
            <h2>Editar nombre</h2>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Cerrar">
            <X size={18} />
          </button>
        </header>
        <p>
          El nombre personalizado será visible para todos los administradores.
        </p>
        <form onSubmit={onSave}>
          <label className="field-label">
            Nombre visible
            <input
              autoFocus
              maxLength={160}
              value={name}
              onChange={(event) => onNameChange(event.target.value)}
              placeholder={
                conversation.metaName ||
                conversation.peerPhone ||
                'Nombre del contacto'
              }
            />
          </label>
          <small>
            {conversation.metaName
              ? `Nombre de WhatsApp: ${conversation.metaName}`
              : 'No hay nombre de perfil de WhatsApp.'}{' '}
            Vacía el campo para volver al nombre o número original.
          </small>
          <footer>
            <button
              type="button"
              className="secondary-button"
              onClick={onClose}
            >
              Cancelar
            </button>
            <button className="primary-button" disabled={saving}>
              {saving ? 'Guardando…' : 'Guardar nombre'}
            </button>
          </footer>
        </form>
        <MarketingConsentControl threadKey={conversation.id} />
      </section>
    </div>
  )
}

function MarketingConsentControl({ threadKey }: { threadKey: string }) {
  const [consent, setConsent] = useState<MarketingConsent | null>(null)
  const [source, setSource] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    void api
      .marketingConsent(threadKey)
      .then((result) => {
        if (!active) return
        setConsent(result)
        setSource(result.source ?? '')
      })
      .catch(() => {
        if (active) setError('No se pudo cargar el consentimiento.')
      })
    return () => {
      active = false
    }
  }, [threadKey])

  async function saveConsent(optedIn: boolean) {
    if (optedIn && !source.trim()) {
      setError(
        'Indica dónde confirmó el cliente que acepta recibir promociones.',
      )
      return
    }
    setBusy(true)
    setError('')
    try {
      setConsent(
        await api.setMarketingConsent(threadKey, optedIn, source.trim()),
      )
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : 'No se pudo guardar el consentimiento.',
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <section
      className="settings-section"
      aria-label="Consentimiento de marketing"
    >
      <div className="settings-section-title">
        <div>
          <span className="eyebrow">CAMPAÑAS</span>
          <h3>Permiso para promociones</h3>
        </div>
      </div>
      <p>
        Incluye a este contacto en campañas solo si aceptó recibir promociones
        por WhatsApp.
      </p>
      <label className="field-label">
        Fuente del permiso
        <input
          value={source}
          maxLength={240}
          onChange={(event) => setSource(event.target.value)}
          placeholder="Ej. formulario de registro en tienda"
        />
      </label>
      <div className="contact-consent-actions">
        <span>
          {consent?.optedIn ? 'Puede recibir campañas' : 'Excluido de campañas'}
        </span>
        {consent?.optedIn ? (
          <button
            type="button"
            className="secondary-button"
            disabled={busy}
            onClick={() => void saveConsent(false)}
          >
            {busy ? 'Guardando…' : 'Retirar permiso'}
          </button>
        ) : (
          <button
            type="button"
            className="primary-button"
            disabled={busy}
            onClick={() => void saveConsent(true)}
          >
            {busy ? 'Guardando…' : 'Registrar permiso'}
          </button>
        )}
      </div>
      {error && <small role="alert">{error}</small>}
    </section>
  )
}
