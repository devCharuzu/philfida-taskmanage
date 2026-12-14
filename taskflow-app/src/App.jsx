import { useEffect } from 'react'
import { Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { useStore } from './store/useStore'
import { useAccess } from './hooks/useAccess'
import AlertDestination from './components/AlertDestination'
import { android } from './lib/platform'
import { DownloadPage, UpdateProvider } from './components/AndroidSettings'
import { ensureServiceWorker, permissionState, desktopDisabled, subscribeToPush } from './lib/notifications'
import { savePushSubscription } from './lib/api'
import LoginPage     from './pages/LoginPage'
import DashboardPage from './pages/DashboardPage'
import DirectorPage  from './pages/DirectorPage'
import RecordsPage   from './pages/RecordsPage'
import UnitHeadPage  from './pages/UnitHeadPage'
import UpcomingAvailabilityPanel from './components/UpcomingAvailabilityPanel'
import AnnouncementPopup from './components/AnnouncementPopup'

function ProtectedRoute({ children, role, hydrated, error }) {
  const session  = useStore(s => s.session)

  if (!hydrated) return (
    <div className="min-h-screen flex flex-col items-center justify-center" style={{ background: 'linear-gradient(135deg, #0a2e0a 0%, #155414 50%, #1a6e1a 100%)' }}>
      <div className="w-12 h-12 border-4 border-white/30 border-t-white rounded-full animate-spin mb-4" />
      <p className="text-white text-sm font-medium">Loading Task Management System...</p>
      <p className="text-green-200 text-xs mt-2">Please wait</p>
      {error && (
        <div className="mt-4 bg-yellow-500/20 border border-yellow-400/50 rounded-lg p-3 max-w-md">
          <p className="text-yellow-200 text-xs">{error}</p>
        </div>
      )}
    </div>
  )

  if (!session) {
    return <Navigate to="/" replace />
  }
  if (role && session.Role !== role) {
    return <Navigate to="/" replace />
  }
  return children
}

// Restore a staff session first. Only a signed-out login page can consume a new callback.
function LoginRoute({ hydrated, error }) {
  const session = useStore(s => s.session)
  if (!hydrated) return (
    <div className="min-h-screen flex flex-col items-center justify-center" style={{ background: 'linear-gradient(135deg, #0a2e0a 0%, #155414 50%, #1a6e1a 100%)' }}>
      <div className="w-12 h-12 border-4 border-white/30 border-t-white rounded-full animate-spin mb-4" />
      <p className="text-white text-sm font-medium">Loading Task Management System...</p>
      <p className="text-green-200 text-xs mt-2">Please wait</p>
      {error && (
        <div className="mt-4 bg-yellow-500/20 border border-yellow-400/50 rounded-lg p-3 max-w-md">
          <p className="text-yellow-200 text-xs">{error}</p>
        </div>
      )}
    </div>
  )

  // Already logged in — redirect to their dashboard
  if (session) {
    if (session.Role === 'Administrator') return <Navigate to="/administrator" replace />
    if (session.Role === 'Director')       return <Navigate to="/director"  replace />
    if (session.Role === 'Records')        return <Navigate to="/records"   replace />
    if (session.Role === 'Unit Head')      return <Navigate to="/unithead"  replace />
    return <Navigate to="/dashboard" replace />
  }

  return <LoginPage />
}


export default function App() {
  const { hydrated, offline } = useAccess()
  const downloadPage = useLocation().pathname === '/android'
  const error = offline ? 'Waiting for a connection…' : null

  const availabilitySchedules = useStore(s => s.globalData.availabilitySchedules)
  const sessionId = useStore(s => s.session?.ID)
  const signingOut = useStore(s => s.signingOut)
  useEffect(() => {
    ensureServiceWorker()
  }, [])

  // Keep this device's subscription attached to the current user. Only runs
  // once permission is already granted — never prompts here (Settings does).
  useEffect(() => {
    if (!sessionId || permissionState() !== 'granted' || desktopDisabled()) return
    let alive = true
    subscribeToPush()
      .then(sub => { if (alive && sub && !desktopDisabled()) return savePushSubscription(sub) })
      .catch(() => {})
    return () => { alive = false }
  }, [sessionId])

  const session = useStore(s => s.session)

  // Mounted once here rather than per page, so the popup appears on whichever
  // dashboard the person lands on after signing in.
  const goToAnnouncements = (announcementId) => {
    // Each role page keeps its own tab state, so ask it to switch via an event
    // rather than lifting that state up for a single interaction. The id is
    // handed over through sessionStorage because the tab mounts *after* this
    // event fires — an event payload alone would arrive before any listener.
    try { sessionStorage.setItem('philfida_open_announcement', String(announcementId ?? '')) } catch { /* ignore */ }
    window.dispatchEvent(new CustomEvent('open-announcements'))
  }

  if (signingOut) return <main role="status" className="grid min-h-screen place-items-center">Signing out…</main>
  return (
    <UpdateProvider enabled={android || (!!session && !downloadPage)}>
    {offline && <button role="status" className="fixed top-0 inset-x-0 z-[10000] bg-amber-100 p-2 text-sm text-amber-950" onClick={() => window.location.reload()}>Connection lost · Tap to reconnect</button>}
    {hydrated && session && <AlertDestination key={"alert-" + session.ID} session={session} />}
    {!downloadPage && session && <AnnouncementPopup key={'news-' + session.ID} onOpenAnnouncements={goToAnnouncements} />}
    {!downloadPage && hydrated && session && <UpcomingAvailabilityPanel key={'availability-' + session.ID} schedules={availabilitySchedules || []} />}
    <Routes>
      <Route path="/android" element={<DownloadPage />} />
      <Route path="/"          element={<LoginRoute hydrated={hydrated} error={error} />} />
      <Route path="/dashboard/settings?" element={<ProtectedRoute hydrated={hydrated} error={error}><DashboardPage /></ProtectedRoute>} />
      <Route path="/unithead/settings?"  element={<ProtectedRoute role="Unit Head" hydrated={hydrated} error={error}><UnitHeadPage /></ProtectedRoute>} />
      <Route path="/administrator/settings?" element={<ProtectedRoute role="Administrator" hydrated={hydrated} error={error}><DirectorPage /></ProtectedRoute>} />
      <Route path="/director/settings?"  element={<ProtectedRoute role="Director" hydrated={hydrated} error={error}><DirectorPage /></ProtectedRoute>} />
      <Route path="/records/settings?"   element={<ProtectedRoute role="Records" hydrated={hydrated} error={error}><RecordsPage /></ProtectedRoute>} />
      <Route path="*"          element={<Navigate to="/" replace />} />
    </Routes>
    </UpdateProvider>
  )
}
