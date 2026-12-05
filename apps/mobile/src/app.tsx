import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'

const AppShell = lazy(() => import('./AppShell'))

function LoadingScreen() {
  return (
    <div className="boot-screen">
      <div className="brand-mark">
        <span>dt</span>
        <i />
      </div>
      <span>Preparando tu bandeja</span>
    </div>
  )
}

export function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<LoadingScreen />}>
        <Routes>
          <Route path="/" element={<Navigate to="/inbox" replace />} />
          <Route element={<AppShell />}>
            <Route path="/login" />
            <Route path="/inbox" />
            <Route path="/inbox/:conversationId" />
            <Route path="/orders" />
            <Route path="/pipeline" />
          </Route>
          <Route path="*" element={<Navigate to="/inbox" replace />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  )
}
