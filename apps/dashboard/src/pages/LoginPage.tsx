import { useState, type FormEvent } from 'react'
import { ChevronRight, ShieldCheck } from 'lucide-react'
import { api, storeSession } from '../lib/api'

export interface AdminUser {
  id: string
  email: string
  role: 'ADMIN'
}

export function LoginPage({
  onLogin,
}: {
  onLogin: (user: AdminUser, token: string) => void
}) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const session = await api.login(email, password)
      storeSession(session.token)
      onLogin(session.user, session.token)
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : 'No se pudo iniciar sesión',
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="login-page">
      <section className="login-card">
        <div className="brand-symbol">
          dt
          <span />
        </div>
        <p className="overline">DULCE TENTACIÓN · CRM</p>
        <h1>
          Tu negocio,
          <br />
          <em>en perspectiva.</em>
        </h1>
        <p className="login-copy">
          Ingresa con tu cuenta de administrador para abrir el panel.
        </p>
        <form onSubmit={(event) => void submit(event)}>
          <label>
            Correo electrónico
            <input
              autoComplete="username"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </label>
          <label>
            Contraseña
            <input
              autoComplete="current-password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </label>
          {error && <p className="inline-error">{error}</p>}
          <button className="primary-button full" disabled={busy}>
            {busy ? 'Entrando…' : 'Entrar al panel'}
            <ChevronRight size={17} />
          </button>
        </form>
        <p className="secure-caption">
          <ShieldCheck size={14} /> Acceso privado para administradores
        </p>
      </section>
    </main>
  )
}
