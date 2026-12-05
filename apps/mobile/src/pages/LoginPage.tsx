import { useState, type FormEvent } from 'react'
import { ChevronLeft, ShieldCheck } from 'lucide-react'
import { api } from '../lib/api'
import { writeSession } from '../lib/session'
import { Button } from '../components/ui/button'

export type StaffUser = { id: string; email: string; role: 'ADMIN' }

export function LoginPage({ onLogin }: { onLogin: (user: StaffUser) => void }) {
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
      await writeSession(session.token)
      onLogin(session.user)
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : 'No se pudo iniciar sesión',
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="login-wrap">
      <div className="login-glow" />
      <section className="login-card">
        <div className="brand-mark large">
          <span>dt</span>
          <i />
        </div>
        <p className="eyebrow">DULCE TENTACIÓN · EQUIPO</p>
        <h1>
          Tu bandeja,
          <br />
          <em>en un solo lugar.</em>
        </h1>
        <p className="muted login-copy">
          Inicia sesión con tu cuenta de administrador para atender
          conversaciones.
        </p>
        <form onSubmit={submit} className="login-form">
          <label>
            Correo electrónico
            <input
              autoComplete="username"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="tu@correo.com"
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
              placeholder="Tu contraseña"
              required
            />
          </label>
          {error && <p className="form-error">{error}</p>}
          <Button disabled={busy} className="login-submit">
            {busy ? 'Entrando…' : 'Entrar a la bandeja'}{' '}
            <ChevronLeft className="arrow-forward" size={17} />
          </Button>
        </form>
        <div className="secure-note">
          <ShieldCheck size={15} /> Acceso privado para administradores
        </div>
      </section>
      <span className="login-footer">CUSTOMER MESSAGING · ADMIN</span>
    </main>
  )
}
