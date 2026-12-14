import { useWorkspaceTab } from '../hooks/useWorkspaceTab'
import DialogSurface from '../components/DialogSurface'
import { useState, useRef, useEffect, lazy, Suspense } from 'react'
import { createPortal } from 'react-dom'
import { useStore } from '../store/useStore'
import { useSync } from '../hooks/useSync'
import { toggleArchive, deleteTask, deleteTasks, restoreTasks, logHistory, createTasks } from '../lib/api'
import PersonnelStatusPanel from '../components/PersonnelStatusPanel'
import TaskList, { TaskHeading } from '../components/TaskList'
import TaskBrowser from '../components/TaskBrowser'
import Workspace from '../components/Workspace'
import UserProfileTab from '../components/UserProfileTab'
import AnnouncementsTab from '../components/AnnouncementsTab'
import CreateTaskForm from '../components/CreateTaskForm'
import DispatchAvailabilityConfirm from '../components/DispatchAvailabilityConfirm'
import EditTaskModal from '../components/EditTaskModal'
import ChatModal from '../components/ChatModal'
import Lightbox from '../components/Lightbox'
import UserManagement from '../components/UserManagement'
import PersonalCalendarTab, { checkAndApplyScheduledPresence } from '../components/PersonalCalendarTab'

const PhoneTests = import.meta.env.MODE === 'taskflow-pilot' && import.meta.env.VITE_ANDROID_PUSH === false
  ? lazy(() => import('../components/PilotPhoneTests')) : null

export default function DirectorPage() {
  const session    = useStore(s => s.session)
  const globalData = useStore(s => s.globalData)
  const { sync }   = useSync()

  const admin = session.Role === 'Administrator'
  const [tab, setTab] = useWorkspaceTab(admin ? 'users' : 'monitor')
  const [chat,          setChat]          = useState(null)
  const [editTask,      setEditTask]      = useState(null)
  const [lightboxFile,  setLightboxFile]  = useState(null)
  const [drawerOpen,    setDrawerOpen]    = useState(false)
  const [testing, setTesting] = useState(false)
  const [selected,      setSelected]      = useState([])
  const [bulkLoading,   setBulkLoading]   = useState(null)
  const [deleteConfirm, setDeleteConfirm] = useState(false)
  const personnelPanelRef = useRef(null)
  const [presence, setPresence] = useState(session?.Status || 'Available')
  const [dispatchConfirm, setDispatchConfirm] = useState(null)
  const [pendingDispatch, setPendingDispatch] = useState(null)
  const [autoUpdateAlert, setAutoUpdateAlert] = useState(null)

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

  // Sync presence state with session status (persists across refreshes)
  // "Read more" in the sign-in popup asks the active page to open its tab.
  useEffect(() => {
    const go = () => setTab('announcements')
    window.addEventListener('open-announcements', go)
    return () => window.removeEventListener('open-announcements', go)
  }, [setTab])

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

    runSchedulerCheck()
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
      const alertTimer = setTimeout(() => setAutoUpdateAlert(null), 10000)
      return () => clearTimeout(alertTimer)
    }
    window.addEventListener('presence-auto-updated', handleAutoUpdate)
    return () => window.removeEventListener('presence-auto-updated', handleAutoUpdate)
  }, [])

  // Tasks assigned to the Director themselves — archived included, so past
  // deadlines still show on the calendar.
  const myCalendarTasks = globalData.tasks
    .filter(t => String(t.EmployeeID) === String(session?.ID))
    .slice().reverse()

  // Filters for task table
  const [filterSearch, setFilterSearch] = useState('')
  const [archiveSearch, setArchiveSearch] = useState('')

  const activeTasks   = globalData.tasks.filter(t => String(t.Archived).toUpperCase() !== 'TRUE').slice().reverse()
  const rawArchivedTasks = globalData.tasks.filter(t => String(t.Archived).toUpperCase() === 'TRUE').slice().reverse()
  const archivedTasks = rawArchivedTasks.filter(t => {
    if (!archiveSearch) return true
    const q = archiveSearch.toLowerCase()
    return t.Title?.toLowerCase().includes(q) || t.EmployeeName?.toLowerCase().includes(q)
  })
  const pendingUsers  = globalData.users.filter(u => u.AccountStatus === 'Pending' && !['Director', 'Administrator'].includes(u.Role)).length
  const nonDirectors  = globalData.users.filter(u => !['Director', 'Administrator'].includes(u.Role) && u.AccountStatus === 'Active')
  const units         = [...new Set(nonDirectors.map(u => u.Unit || u.Office).filter(Boolean))]

  async function handleArchive(taskId, archived) {
    try {
      await toggleArchive(taskId, archived)
      await logHistory(taskId, archived ? 'Archived' : 'Restored', session?.Name || 'Director')
      await sync()
    } catch (error) { window.alert(error.message || 'Could not change the archive.') }
  }

  function toggleSelect(taskId) {
    setSelected(prev => prev.includes(taskId) ? prev.filter(id => id !== taskId) : [...prev, taskId])
  }
  function toggleSelectAll(taskIds) {
    if (taskIds.every(id => selected.includes(id))) setSelected(prev => prev.filter(id => !taskIds.includes(id)))
    else setSelected(prev => [...new Set([...prev, ...taskIds])])
  }
  async function handleBulkRestore() {
    setBulkLoading('restore')
    try {
      await restoreTasks(selected)
      await Promise.all(selected.map(id => logHistory(id, 'Restored', session?.Name || 'Director')))
      setSelected([]); await sync()
    } catch (error) { window.alert(error.message || 'Could not update archived tasks.') }
    finally { setBulkLoading(null) }
  }
  async function handleBulkDelete() {
    setBulkLoading('delete')
    try {
      await deleteTasks(selected)
      setSelected([]); setDeleteConfirm(false); await sync()
    } catch (error) { window.alert(error.message || 'Could not update archived tasks.') }
    finally { setBulkLoading(null) }
  }

  const taskProps = {
    session, data: globalData, onEdit: setEditTask, onFile: setLightboxFile, onArchive: handleArchive,
    onChat: task => setChat({ taskId: task.TaskID, taskTitle: task.Title }),
  }

  return (
    <>
      <Workspace tab={tab} setTab={setTab} setDrawerOpen={setDrawerOpen} badges={{ users: pendingUsers }}>

        {tab === 'monitor' && (
          <div className="work-page">
            <TaskHeading title="Task monitor" onDispatch={admin ? undefined : () => { setDrawerOpen(true); personnelPanelRef.current?.close() }}>
              <PersonnelStatusPanel ref={personnelPanelRef} users={nonDirectors} />
              {!admin && PhoneTests && <button type="button" aria-label="Phone tests" title="Phone tests"
                className="btn-secondary flex items-center justify-center gap-2 text-sm h-10 px-2.5"
                onClick={() => { personnelPanelRef.current?.close(); setTesting(true) }}>
                <i className="bi bi-phone" aria-hidden="true" /><span className="hidden md:inline">Phone tests</span>
              </button>}
            </TaskHeading>
            <TaskBrowser {...taskProps} tasks={activeTasks} units={units} search={filterSearch} setSearch={setFilterSearch} />
          </div>
        )}

        {tab === 'archive' && (
          <div className="work-page">
            <TaskHeading title="Archive" />
            <div className="archive-filter">
              <div className="task-search">
                <label>
                  <i className="bi bi-search" aria-hidden="true" />
                  <input type="search" aria-label="Search archive" placeholder="Search archive" value={archiveSearch}
                    onChange={e => setArchiveSearch(e.target.value)} />
                </label>
              </div>
               {!!archivedTasks.length && (
                <label>
                  <input type="checkbox" checked={archivedTasks.every(t => selected.includes(t.TaskID))}
                    onChange={() => toggleSelectAll(archivedTasks.map(t => t.TaskID))} />
                  Select all
                </label>
              )}
              {selected.length > 0 && (
                <div className="archive-actions">
                  <span>{selected.length} selected</span>
                  <button onClick={handleBulkRestore} disabled={!!bulkLoading}>Restore</button>
                  <button className="danger" onClick={() => setDeleteConfirm(true)} disabled={!!bulkLoading}>Delete</button>
                  <button aria-label="Clear selection" onClick={() => setSelected([])}><i className="bi bi-x-lg" /></button>
                </div>
              )}
            </div>
            <TaskList {...taskProps} title="Archived tasks" tasks={archivedTasks}
              empty={archiveSearch ? 'No archived tasks match your search.' : 'No archived tasks yet.'}
              selected={selected} onSelect={toggleSelect} onDelete={async id => { try { await deleteTask(id); await sync() } catch (error) { window.alert(error.message) } }} />
          </div>
        )}

          {tab === 'calendar' && (
            <PersonalCalendarTab
              tasks={myCalendarTasks}
              userId={session?.ID}
              /* Directors dispatch tasks rather than receive them, so the
                 assigned-deadlines list is always empty for this role. */
              showTaskDeadlines={false}
              onViewTask={(taskId, titleText) => {
                setTab('monitor')
                setFilterSearch(titleText.replace(/^\[\s*[^\]]+\s*\]\s*/, '').trim())
              }}
            />
          )}

          {tab === 'users' && (
            <div className="flex flex-col h-full">
              {/* Header */}
              <div className="flex items-center justify-between px-4 md:px-6 lg:px-8 py-4 border-b border-slate-200 bg-white flex-shrink-0">
                <div className="min-w-0">
                  <h1 className="mb-0 text-lg sm:text-xl font-bold tracking-tight leading-snug text-slate-900">User management</h1>
                </div>
              </div>
              {/* Content */}
              <div className="flex-1 overflow-auto px-4 md:px-6 lg:px-8 pt-4 pb-0">
                <div className="mb-4">
                  <UserManagement users={globalData.users} onSync={sync} />
                </div>
              </div>
            </div>
          )}

          {/* ── PROFILE TAB ── */}
          {tab === 'announcements' && <AnnouncementsTab />}

          {tab === 'profile' && (
            <UserProfileTab onSettings={() => setTab('settings')} presence={presence} setPresence={setPresence} />
          )}

        </Workspace>

      {/* ── DISPATCH DRAWER (slide-in from right) ── */}
      {!admin && drawerOpen && (
        <>
          <div id="drawer-backdrop" className="fixed inset-0 bg-black/40 z-40 backdrop-blur-sm" onClick={() => setDrawerOpen(false)} />
          <DialogSurface aria-label="Dispatch task" onDismiss={() => setDrawerOpen(false)} id="drawer-content" className="task-drawer fixed right-0 top-0 h-full w-full bg-white z-50 flex flex-col shadow-2xl"
            style={{ animation: 'slideRight 0.25s ease' }}>
            <style>{`@keyframes slideRight { from { transform: translateX(100%) } to { transform: translateX(0) } }`}</style>
            {/* Drawer header */}
            <div className="flex items-center gap-3 px-5 py-4 flex-shrink-0 header-gradient">
              <div className="w-9 h-9 bg-white/15 rounded-lg flex items-center justify-center flex-shrink-0">
                <i className="bi bi-send text-white text-base" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="mb-0 text-white font-semibold text-[15px] leading-tight tracking-tight">Dispatch new task</p>
                <p className="mb-0 mt-0.5 text-green-100/80 text-[11px] font-medium leading-tight">Assign to unit personnel</p>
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
                users={globalData.users}
                availabilitySchedules={globalData.availabilitySchedules || []}
                onSync={async () => { await sync() }}
                setDispatchConfirm={setDispatchConfirm}
                setPendingDispatch={setPendingDispatch}
                onCloseDrawer={() => setDrawerOpen(false)}
              />
            </div>
          </DialogSurface>
        </>
      )}

      {/* ── MODALS ── */}
      {PhoneTests && testing && <Suspense fallback={<div role="status" className="fixed bottom-6 left-5 bg-white p-3 rounded-lg shadow">Loading phone tests…</div>}>
        <PhoneTests director={session.ID} users={globalData.users} onClose={() => setTesting(false)} />
      </Suspense>}
      {chat        && <ChatModal      taskId={chat.taskId} taskTitle={chat.taskTitle} onClose={() => setChat(null)} onSync={sync} />}
      {editTask    && <EditTaskModal  task={editTask}      onClose={() => setEditTask(null)} onSync={sync} />}
      {lightboxFile && <Lightbox      file={lightboxFile}  onClose={() => setLightboxFile(null)} />}

      {/* Global Print Preview Modal */}

      {!admin && <DispatchAvailabilityConfirm
        dispatchConfirm={dispatchConfirm}
        pendingDispatch={pendingDispatch}
        onCancel={cancelDispatch}
        onConfirm={confirmDispatch}
      />}

      {deleteConfirm && createPortal(
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <DialogSurface aria-label="Confirm deletion" onDismiss={() => setDeleteConfirm(false)} className="bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden">
            <div className="bg-red-600 px-5 py-4 flex items-center gap-3">
              <div className="w-10 h-10 bg-white/20 rounded-full flex items-center justify-center flex-shrink-0">
                <i className="bi bi-trash3-fill text-white text-lg" />
              </div>
              <div>
                <p className="text-white font-bold text-sm">Permanent Deletion</p>
                <p className="text-white text-xs mt-0.5">This cannot be undone</p>
              </div>
            </div>
            <div className="p-5">
              <p className="text-slate-700 text-sm mb-2 leading-relaxed">
                Permanently delete <strong>{selected.length} task{selected.length > 1 ? 's' : ''}</strong> and all associated comments and notifications?
              </p>
              <p className="text-red-600 text-xs font-semibold mb-5">⚠ This action cannot be reversed.</p>
              <div className="flex gap-3">
                <button onClick={() => setDeleteConfirm(false)} className="btn-secondary flex-1 py-2.5">Cancel</button>
                <button
                  onClick={handleBulkDelete}
                  disabled={bulkLoading === 'delete'}
                  className="flex-1 py-2.5 rounded-lg font-semibold text-white border-0 bg-red-600 hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                  {bulkLoading === 'delete'
                    ? <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin inline-block" />
                    : <><i className="bi bi-trash3-fill" /> Delete</>}
                </button>
              </div>
            </div>
          </DialogSurface>
        </div>,
        document.body
      )}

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
