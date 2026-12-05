import { Bell, Check, ShieldCheck, UserRound, X } from 'lucide-react'
import type { FormEvent } from 'react'
import type { StaffUser } from '../pages/LoginPage'
import { Button } from './ui/button'
import { initials } from '../lib/presentation'

export type PushState =
  | 'unavailable'
  | 'inactive'
  | 'registering'
  | 'enabled'
  | 'denied'
  | 'failed'

interface AdminDrawerProps {
  user: StaffUser
  pushState: PushState
  testMode: { enabled: boolean; phoneNumber: string }
  savingTestMode: boolean
  onTestModeChange: (mode: { enabled: boolean; phoneNumber: string }) => void
  onSaveTestMode: (event: FormEvent<HTMLFormElement>) => void
  onEnablePush: () => void
  onLogout: () => void
  onClose: () => void
}

export function AdminDrawer({
  user,
  pushState,
  testMode,
  savingTestMode,
  onTestModeChange,
  onSaveTestMode,
  onEnablePush,
  onLogout,
  onClose,
}: AdminDrawerProps) {
  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside
        className="admin-drawer"
        onClick={(event) => event.stopPropagation()}
      >
        <header>
          <div>
            <span className="eyebrow">ESPACIO DE TRABAJO</span>
            <h2>Administración</h2>
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={onClose}
            aria-label="Cerrar"
          >
            <X size={19} />
          </Button>
        </header>
        <div className="admin-user">
          <div className="user-avatar large-user">{initials(user.email)}</div>
          <div>
            <strong>{user.email}</strong>
            <span>Administrador</span>
          </div>
        </div>
        <div className="setting-card">
          <div className="setting-icon">
            <ShieldCheck size={18} />
          </div>
          <div>
            <strong>Cuenta protegida</strong>
            <span>Sesión individual de administrador</span>
          </div>
          <Check size={16} />
        </div>
        <div className="setting-card">
          <div className="setting-icon violet">
            <Bell size={18} />
          </div>
          <div>
            <strong>Notificaciones push</strong>
            <span>
              {pushState === 'enabled'
                ? 'Notificaciones activadas en este dispositivo'
                : pushState === 'unavailable'
                  ? 'Disponible en la app Android'
                  : pushState === 'denied'
                    ? 'Permiso denegado en los ajustes del dispositivo'
                    : pushState === 'failed'
                      ? 'No se pudo activar. Revisa la configuración de Firebase.'
                      : 'Recibe avisos de nuevos mensajes en este dispositivo.'}
            </span>
          </div>
          {pushState === 'enabled' ? (
            <Check size={16} />
          ) : (
            <button
              className="push-enable"
              onClick={onEnablePush}
              disabled={
                pushState === 'unavailable' || pushState === 'registering'
              }
            >
              {pushState === 'registering'
                ? 'Activando…'
                : pushState === 'unavailable'
                  ? 'Android'
                  : 'Activar'}
            </button>
          )}
        </div>
        <form className="test-mode-card" onSubmit={onSaveTestMode}>
          <div className="test-mode-heading">
            <div>
              <strong>Modo de prueba</strong>
              <span>Limita las respuestas automáticas a un número.</span>
            </div>
            <button
              type="button"
              className={`test-mode-switch ${testMode.enabled ? 'on' : ''}`}
              role="switch"
              aria-checked={testMode.enabled}
              onClick={() =>
                onTestModeChange({ ...testMode, enabled: !testMode.enabled })
              }
            >
              <i />
            </button>
          </div>
          <label>
            Número permitido
            <input
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              maxLength={32}
              value={testMode.phoneNumber}
              onChange={(event) =>
                onTestModeChange({
                  ...testMode,
                  phoneNumber: event.target.value,
                })
              }
              placeholder="+502 1234 5678"
            />
            <small>
              Incluye el código de país. Otros mensajes se guardan y el agente
              los omite.
            </small>
          </label>
          <Button disabled={savingTestMode}>
            {savingTestMode ? 'Guardando…' : 'Guardar modo de prueba'}
          </Button>
        </form>
        <div className="drawer-divider" />
        <button className="drawer-logout" onClick={onLogout}>
          <UserRound size={17} /> Cerrar sesión
        </button>
        <p className="drawer-version">
          CUSTOMER MESSAGING <span>·</span> ADMIN
        </p>
      </aside>
    </div>
  )
}
