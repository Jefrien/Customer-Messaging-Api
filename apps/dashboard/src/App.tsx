import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'

const DashboardShell = lazy(
  async () =>
    await import('./DashboardShell').then((module) => ({
      default: module.DashboardShell,
    })),
)

function LoadingScreen() {
  return (
    <div className="loading-screen">
      <div className="brand-symbol">
        dt
        <span />
      </div>
      <span>Cargando CRM…</span>
    </div>
  )
}

export function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<LoadingScreen />}>
        <Routes>
          <Route path="/" element={<Navigate to="/dashboard" replace />} />
          <Route path="/:section" element={<DashboardShell />} />
          <Route
            path="/:section/:conversationId"
            element={<DashboardShell />}
          />
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  )
}
