import { useState, useEffect } from 'react'
import { useStore } from '../store/useStore'
import { useSync } from '../hooks/useSync'
import { setTaskStatus } from '../lib/api'
import { TaskHeading } from '../components/TaskList'
import TaskBrowser from '../components/TaskBrowser'
import Workspace from '../components/Workspace'
import UserProfileTab from '../components/UserProfileTab'
import ChatModal from '../components/ChatModal'
import Lightbox from '../components/Lightbox'
import PersonalCalendarTab, { checkAndApplyScheduledPresence } from '../components/PersonalCalendarTab'
import AnnouncementsTab from '../components/AnnouncementsTab'
import PersonnelStatusPanel from '../components/PersonnelStatusPanel'

export default function DashboardPage() {
  const session    = useStore(s => s.session)
  const globalData = useStore(s => s.globalData)
  const { sync }   = useSync()

  const [chat,         setChat]         = useState(null)
  const [lightboxFile, setLightboxFile] = useState(null)
  const [filterSearch, setFilterSearch] = useState('')
  const [presence,     setPresence]     = useState(session?.Status || 'Available')
  const [loadingTask,  setLoadingTask]  = useState(null)
  const [tab,          setTab]          = useState('my-tasks')
  const [autoUpdateAlert, setAutoUpdateAlert] = useState(null)
  // Sync presence state with session status (H11 fix for refresh persistence)
  // "Read more" in the sign-in popup asks the active page to open its tab.
  useEffect(() => {
    const go = () => setTab('announcements')
    window.addEventListener('open-announcements', go)
    return () => window.removeEventListener('open-announcements', go)
  }, [])

  useEffect(() => {
    if (session?.Status) setPresence(session.Status)
  }, [session?.Status])

  // Background automated presence checker (Travel/Leave Scheduler) via calendar reminders
  useEffect(() => {
    if (!session?.ID) return

    const runSchedulerCheck = async () => {
      try {
        await checkAndApplyScheduledPresence(session.ID, sync)
      } catch (err) {
        console.error('[PRESENCE-SCHEDULER] error:', err)
      }
    }

    // Run immediately on dashboard load
    runSchedulerCheck()

    // Periodically run check every 30 seconds
    const checkTimer = setInterval(runSchedulerCheck, 30000)
    return () => clearInterval(checkTimer)
  }, [session?.ID, sync])

  // Listener for auto-applied status toasts
  useEffect(() => {
    const handleAutoUpdate = (e) => {
      const status = e.detail?.status
      if (!status) { sync(); return }
      setAutoUpdateAlert(status)
      setPresence(status)
      sync()
      // Auto-dismiss the float toast after 10 seconds
      const alertTimer = setTimeout(() => setAutoUpdateAlert(null), 10000)
      return () => clearTimeout(alertTimer)
    }
    window.addEventListener('presence-auto-updated', handleAutoUpdate)
    return () => window.removeEventListener('presence-auto-updated', handleAutoUpdate)
  }, [])

  const myTasks = globalData.tasks
    .filter(t => String(t.EmployeeID) === String(session?.ID) && String(t.Archived).toUpperCase() !== 'TRUE')
    .slice().reverse()

  const myCalendarTasks = globalData.tasks
    .filter(t => String(t.EmployeeID) === String(session?.ID))
    .slice().reverse()

  async function handleStatusUpdate(taskId, status) {
    setLoadingTask(taskId)
    try { await setTaskStatus(taskId, status, session?.Name || '', session?.ID); await sync() }
    finally { setLoadingTask(null) }
  }

  const activeCount    = myTasks.filter(t => t.Status !== 'Completed').length

  // All active personnel (same roster the Director sees) so employees can
  // check each other's availability. globalData.users is already scoped to
  // the viewer's region by getData().
  const personnel = globalData.users.filter(u => u.Role !== 'Director' && u.AccountStatus === 'Active')

  return (
    <>
      <Workspace tab={tab} setTab={setTab} badges={{ 'my-tasks': activeCount }}>

        {tab === 'my-tasks' && (
          <div className="work-page">
            <TaskHeading title="My tasks">
              <PersonnelStatusPanel users={personnel} />
            </TaskHeading>
            <TaskBrowser tasks={myTasks} search={filterSearch} setSearch={setFilterSearch}
              session={session} data={globalData} loading={loadingTask}
              onStatus={handleStatusUpdate} onFile={setLightboxFile}
              onChat={task => setChat({ taskId: task.TaskID, taskTitle: task.Title })} />
          </div>
        )}
          {/* Calendar Panel */}
          {tab === 'calendar' && (
            <div
              id="panel-calendar"
              className="flex-1 flex flex-col overflow-hidden"
            >
              <PersonalCalendarTab
                tasks={myCalendarTasks}
                userId={session?.ID}
                onViewTask={(taskId, titleText) => {
                  setTab('my-tasks')
                  setFilterSearch(titleText.replace(/^\[\s*[^\]]+\s*\]\s*/, '').trim())
                }}
              />
            </div>
          )}

          {tab === 'announcements' && (
            <div id="panel-announcements"
              className="flex-1 flex flex-col overflow-hidden">
              <AnnouncementsTab />
            </div>
          )}

          {/* Profile Panel */}
          {tab === 'profile' && (
            <div
              id="panel-profile"
              className="flex-1 flex flex-col overflow-hidden"
            >
              <UserProfileTab presence={presence} setPresence={setPresence} />
            </div>
          )}
        </Workspace>

      {chat         && <ChatModal taskId={chat.taskId} taskTitle={chat.taskTitle} onClose={() => setChat(null)} onSync={sync} />}
      {lightboxFile && <Lightbox file={lightboxFile} onClose={() => setLightboxFile(null)} />}

      {/* ── AUTO-UPDATE TOAST ALERT ── */}
      {autoUpdateAlert && (
        <div className="fixed top-4 right-4 z-toast max-w-sm w-full bg-green-900 text-white rounded-xl shadow-lg border border-green-800/60 p-4 animate-in-right flex items-start gap-3">
          <div className="w-9 h-9 bg-white/10 rounded-xl flex items-center justify-center flex-shrink-0 border border-white/20 text-green-400">
            <i className="bi bi-patch-check-fill text-lg leading-none" />
          </div>
          <div className="flex-1 min-w-0">
            <h4 className="text-xs font-black uppercase tracking-wider text-green-400">Status Triggered</h4>
            <p className="text-[11px] font-bold text-slate-100 leading-snug mt-1">
              Your availability presence has been auto-updated in advance based on your schedule:
            </p>
            <p className="text-[10px] font-mono bg-black/30 rounded px-2 py-1 mt-1.5 text-green-300 font-semibold border border-white/5 break-all select-all">
              {autoUpdateAlert}
            </p>
          </div>
          <button
            onClick={() => setAutoUpdateAlert(null)}
            className="text-slate-400 hover:text-white text-base font-bold leading-none select-none transition-colors"
          >
            &times;
          </button>
        </div>
      )}
    </>
  )
}
