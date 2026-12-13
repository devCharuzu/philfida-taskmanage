import DialogSurface from '../components/DialogSurface'
import PersonnelStatusPanel from '../components/PersonnelStatusPanel'
import { useState, useEffect } from 'react'
import { useStore } from '../store/useStore'
import { useSync } from '../hooks/useSync'
import { setTaskStatus, createTasks } from '../lib/api'
import { TaskHeading } from '../components/TaskList'
import TaskBrowser from '../components/TaskBrowser'
import Workspace from '../components/Workspace'
import UserProfileTab from '../components/UserProfileTab'
import ChatModal from '../components/ChatModal'
import Lightbox from '../components/Lightbox'
import CreateTaskForm from '../components/CreateTaskForm'
import DispatchAvailabilityConfirm from '../components/DispatchAvailabilityConfirm'
import EditTaskModal from '../components/EditTaskModal'
import PersonalCalendarTab, { checkAndApplyScheduledPresence } from '../components/PersonalCalendarTab'
import AnnouncementsTab from '../components/AnnouncementsTab'

export default function UnitHeadPage() {
  const session    = useStore(s => s.session)
  const rawGlobal = useStore(s => s.globalData)
  const globalData = {
    tasks:         rawGlobal?.tasks         ?? [],
    users:         rawGlobal?.users         ?? [],
    comments:      rawGlobal?.comments      ?? [],
    notifications: rawGlobal?.notifications ?? [],
    history:       rawGlobal?.history       ?? [],
    availabilitySchedules: rawGlobal?.availabilitySchedules ?? [],
  }
  const { sync }   = useSync()

  const [tab,          setTab]         = useState('my-tasks')
  const [monitorFilter, setMonitorFilter] = useState('director-assigned')
  const [filterSearch, setFilterSearch]   = useState('')
  const [chat,         setChat]        = useState(null)
  const [lightboxFile, setLightboxFile]= useState(null)
  const [presence,     setPresence]    = useState(session?.Status || 'Available')
  const [loadingTask,  setLoadingTask] = useState(null)
  const [drawerOpen,   setDrawerOpen]  = useState(false)
  const [dispatchConfirm, setDispatchConfirm] = useState(null)
  const [pendingDispatch, setPendingDispatch] = useState(null)
  const [editTask,           setEditTask]           = useState(null)

  async function confirmDispatch() {
    if (!pendingDispatch) return
    await createTasks(pendingDispatch)
    await sync()
    setDispatchConfirm(null)
    setPendingDispatch(null)
    setDrawerOpen(false)
  }

  function cancelDispatch() {
    setDispatchConfirm(null)
    setPendingDispatch(null)
  }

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
  const [autoUpdateAlert, setAutoUpdateAlert] = useState(null)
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

  const myUnit = session?.Unit || session?.Office || ''

  const myTasks = globalData.tasks
    .filter(t => String(t.EmployeeID) === String(session?.ID) && String(t.Archived).toUpperCase() !== 'TRUE')
    .slice().reverse()

  const myCalendarTasks = globalData.tasks
    .filter(t => String(t.EmployeeID) === String(session?.ID))
    .slice().reverse()

  const unitEmployees = globalData.users.filter(u =>
    u.Role === 'Employee' &&
    (u.Unit === myUnit || u.Office === myUnit) &&
    u.AccountStatus === 'Active'
  )

  const unitTasks = globalData.tasks
    .filter(t => {
      const emp = globalData.users.find(u => String(u.ID) === String(t.EmployeeID))
      return emp && (emp.Unit === myUnit || emp.Office === myUnit) &&
        String(t.EmployeeID) !== String(session?.ID) &&
        String(t.Archived).toUpperCase() !== 'TRUE'
    })
    .slice().reverse()

  // Separate unit tasks by assignment source using history
  const directorAssignedTasks = unitTasks.filter(t => {
    const taskHistory = globalData.history.filter(h => String(h.TaskID) === String(t.TaskID))
    const dispatchedEntry = taskHistory.find(h => h.Action === 'Dispatched')
    if (!dispatchedEntry) return false

    const actor = dispatchedEntry.ActorID && globalData.users.find(u => String(u.ID) === String(dispatchedEntry.ActorID))
    if (actor) return actor.Role === 'Director'

    // Check if actor is Director or contains 'Director'
    const actorIsDirector = dispatchedEntry.Actor === 'Director' ||
      dispatchedEntry.Actor?.toLowerCase().includes('director')

    // Also check if the actor is a user with Director role
    const actorUser = globalData.users.find(u => u.Name === dispatchedEntry.Actor || u.ID === dispatchedEntry.Actor)
    const actorHasDirectorRole = actorUser?.Role === 'Director'

    return actorIsDirector || actorHasDirectorRole
  })

  const unitHeadAssignedTasks = unitTasks.filter(t => {
    const taskHistory = globalData.history.filter(h => String(h.TaskID) === String(t.TaskID))
    const dispatchedEntry = taskHistory.find(h => h.Action === 'Dispatched')
    if (!dispatchedEntry) return false

    const actor = dispatchedEntry.ActorID && globalData.users.find(u => String(u.ID) === String(dispatchedEntry.ActorID))
    if (actor) return actor.Role === 'Unit Head'

    // Check if actor matches current user (unit head)
    const isUnitHead = dispatchedEntry.Actor === session?.Name ||
      dispatchedEntry.Actor === session?.ID ||
      (session?.Name && dispatchedEntry.Actor?.toLowerCase() === session?.Name?.toLowerCase())

    // Also check if the actor is a user with Unit Head role (if that role exists)
    const actorUser = globalData.users.find(u => u.Name === dispatchedEntry.Actor || u.ID === dispatchedEntry.Actor)
    const actorHasUnitHeadRole = actorUser?.Role === 'Unit Head'

    return isUnitHead || actorHasUnitHeadRole
  })

  // Fallback for tasks without Dispatched history - classify as unit head assigned by default
  const unassignedTasks = unitTasks.filter(t => {
    const taskHistory = globalData.history.filter(h => String(h.TaskID) === String(t.TaskID))
    const dispatchedEntry = taskHistory.find(h => h.Action === 'Dispatched')
    return !dispatchedEntry
  })

  // Add unassigned tasks to unit head assigned tasks as fallback
  const finalUnitHeadAssignedTasks = [...unitHeadAssignedTasks, ...unassignedTasks]

  async function handleStatusUpdate(taskId, status) {
    setLoadingTask(taskId)
    try { await setTaskStatus(taskId, status, session?.Name || '', session?.ID); await sync() }
    finally { setLoadingTask(null) }
  }

  const stats = {
    myActive:      myTasks.filter(t => t.Status !== 'Completed').length,
    unitActive:    unitTasks.filter(t => t.Status !== 'Completed').length,
  }

  const [personalSearch, setPersonalSearch] = useState('')
  const fromDirector = monitorFilter === 'director-assigned'
  const sourceTasks = fromDirector ? directorAssignedTasks : finalUnitHeadAssignedTasks
  const openChat = task => setChat({ taskId: task.TaskID, taskTitle: task.Title })
  const availability = <PersonnelStatusPanel users={unitEmployees} />

  return (
    <>
      <Workspace tab={tab} setTab={setTab} badges={{ 'my-tasks': stats.myActive, monitor: stats.unitActive }}>

        {tab === 'my-tasks' && (
          <div className="work-page">
            <TaskHeading title="My tasks">{availability}</TaskHeading>
            <TaskBrowser tasks={myTasks} search={personalSearch} setSearch={setPersonalSearch}
              session={session} data={globalData} loading={loadingTask}
              onEdit={setEditTask} onStatus={handleStatusUpdate} onFile={setLightboxFile} onChat={openChat} />
          </div>
        )}
        {tab === 'monitor' && (
          <div className="work-page">
            <TaskHeading title="Unit monitor" onDispatch={() => { setMonitorFilter('my-assigned'); setDrawerOpen(true) }}>{availability}</TaskHeading>
            <div className="work-source" role="group" aria-label="Assignment source">
              <button aria-pressed={fromDirector} onClick={() => setMonitorFilter('director-assigned')}>From director ({directorAssignedTasks.length})</button>
              <button aria-pressed={!fromDirector} onClick={() => setMonitorFilter('my-assigned')}>My dispatches ({finalUnitHeadAssignedTasks.length})</button>
            </div>
            <TaskBrowser unitMonitor tasks={sourceTasks} search={filterSearch} setSearch={setFilterSearch}
              session={session} data={globalData}
              onEdit={fromDirector ? undefined : setEditTask} onFile={setLightboxFile} onChat={fromDirector ? undefined : openChat} />
          </div>
        )}

          {tab === 'calendar' && (
            <PersonalCalendarTab
              tasks={myCalendarTasks}
              userId={session?.ID}
              onViewTask={(taskId, titleText) => {
                setTab('my-tasks')
                setPersonalSearch(titleText.replace(/^\[\s*[^\]]+\s*\]\s*/, '').trim())
              }}
            />
          )}

          {/* ── PROFILE TAB ── */}
          {tab === 'announcements' && <AnnouncementsTab />}

          {tab === 'profile' && (
            <UserProfileTab presence={presence} setPresence={setPresence} />
          )}

        </Workspace>

      {/* ── ASSIGN DRAWER ── */}
      {drawerOpen && (
        <>
          <div className="fixed inset-0 bg-black/40 z-40 backdrop-blur-sm" onClick={() => setDrawerOpen(false)} />
          <DialogSurface aria-label="Dispatch task" onDismiss={() => setDrawerOpen(false)} className="task-drawer fixed right-0 top-0 h-full w-full bg-white z-50 flex flex-col shadow-2xl"
            style={{ animation: 'slideRight 0.25s ease' }}>
            <style>{`@keyframes slideRight { from { transform: translateX(100%) } to { transform: translateX(0) } }`}</style>
            {/* Drawer header */}
            <div className="flex items-center gap-3 px-5 py-4 flex-shrink-0 header-gradient">
              <div className="w-9 h-9 bg-white/15 rounded-lg flex items-center justify-center flex-shrink-0">
                <i className="bi bi-send text-white text-base" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="mb-0 text-white font-semibold text-[15px] leading-tight tracking-tight">Assign task</p>
                <p className="mb-0 mt-0.5 text-green-100/80 text-[11px] font-medium leading-tight">To unit personnel</p>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close"
                className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg text-white/70 transition-colors hover:bg-white/15 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
              >
                <i className="bi bi-x-lg text-sm" />
              </button>
            </div>
            {/* Drawer body — scrollable */}
            <div className="flex-1 overflow-y-auto p-5">
              <CreateTaskForm
                users={unitEmployees.map(u => ({ ...u, Role: 'Employee' }))}
                availabilitySchedules={globalData.availabilitySchedules || []}
                onSync={async () => { await sync(); setDrawerOpen(false) }}
                setDispatchConfirm={setDispatchConfirm}
                setPendingDispatch={setPendingDispatch}
                onCloseDrawer={() => setDrawerOpen(false)}
              />
            </div>
          </DialogSurface>
        </>
      )}

      {chat         && <ChatModal taskId={chat.taskId} taskTitle={chat.taskTitle} onClose={() => setChat(null)} onSync={sync} />}
      {lightboxFile && <Lightbox file={lightboxFile} onClose={() => setLightboxFile(null)} />}
      {editTask     && <EditTaskModal task={editTask} onClose={() => setEditTask(null)} onSync={sync} />}

      <DispatchAvailabilityConfirm
        dispatchConfirm={dispatchConfirm}
        pendingDispatch={pendingDispatch}
        onCancel={cancelDispatch}
        onConfirm={confirmDispatch}
      />
      {/* ── AUTO-UPDATE TOAST ALERT ── */}
      {autoUpdateAlert && (
        <div className="fixed top-4 right-4 z-toast max-w-sm w-full bg-green-900 text-white rounded-xl shadow-lg border border-green-800/60 p-4 animate-in-right flex items-start gap-3">
          <div className="w-9 h-9 bg-white/10 rounded-xl flex items-center justify-center flex-shrink-0 border border-white/20 text-green-400">
            <i className="bi bi-patch-check-fill text-lg leading-none" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="font-bold text-xs leading-tight uppercase tracking-wider text-green-400">Status Activated</p>
            <p className="text-[11px] text-green-100 font-medium mt-1 leading-relaxed">
              Your availability status has been automatically updated to <span className="font-bold underline text-white">{autoUpdateAlert}</span> based on your advance personal calendar schedule.
            </p>
          </div>
          <button onClick={() => setAutoUpdateAlert(null)} className="text-white/40 hover:text-white transition-colors p-1 -mt-1 -mr-1">
            <i className="bi bi-x-lg text-xs" />
          </button>
        </div>
      )}
    </>
  )
}
