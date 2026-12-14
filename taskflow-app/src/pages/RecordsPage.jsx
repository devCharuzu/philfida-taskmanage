import { useWorkspaceTab } from '../hooks/useWorkspaceTab'
import { Avatar } from '../components/ProfilePhoto'
import DialogSurface from '../components/DialogSurface'
import { useState, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { useStore } from '../store/useStore'
import { useSync } from '../hooks/useSync'
import { toggleArchive, deleteTask, deleteTasks, restoreTasks, logHistory, createTasks, getSignedFileUrl } from '../lib/api'
import { normalizeStatus } from '../components/PresenceToggle'
import TaskList, { TaskHeading, Availability } from '../components/TaskList'
import TaskBrowser from '../components/TaskBrowser'
import Workspace from '../components/Workspace'
import UserProfileTab from '../components/UserProfileTab'
import AnnouncementsTab from '../components/AnnouncementsTab'
import CreateTaskForm from '../components/CreateTaskForm'
import DispatchAvailabilityConfirm from '../components/DispatchAvailabilityConfirm'
import EditTaskModal from '../components/EditTaskModal'
import ChatModal from '../components/ChatModal'
import Lightbox from '../components/Lightbox'
import PersonalCalendarTab, { checkAndApplyScheduledPresence } from '../components/PersonalCalendarTab'

export default function RecordsPage() {
  const session    = useStore(s => s.session)
  const globalData = useStore(s => s.globalData)
  const { sync }   = useSync()

  const [tab,           setTab]           = useWorkspaceTab('monitor')
  const [chat,          setChat]          = useState(null)
  const [editTask,      setEditTask]      = useState(null)
  const [lightboxFile,  setLightboxFile]  = useState(null)
  const [drawerOpen,    setDrawerOpen]    = useState(false)
  const [selected,      setSelected]      = useState([])
  const [bulkLoading,   setBulkLoading]   = useState(null)
  const [deleteConfirm, setDeleteConfirm] = useState(false)
  const [personnelModalOpen, setPersonnelModalOpen] = useState(false)
  const [selectedPersonnel, setSelectedPersonnel] = useState(null)
  const [travelOrderSignedUrl, setTravelOrderSignedUrl] = useState('')
  const [travelOrderLoading, setTravelOrderLoading] = useState(false)
  const [presence, setPresence] = useState(session?.Status || 'Available')
  const [dispatchConfirm, setDispatchConfirm] = useState(null)
  const [pendingDispatch, setPendingDispatch] = useState(null)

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

  const myCalendarTasks = globalData.tasks
    .filter(t => String(t.EmployeeID) === String(session?.ID))
    .slice().reverse()

  // Resolve travel order file path → signed URL when the personnel detail modal opens
  useEffect(() => {
    setTravelOrderSignedUrl('')
    if (!selectedPersonnel?.Status?.startsWith('Official Travel')) return
    const raw = selectedPersonnel.Status
    const match = raw.match(/\[TO:(.*?)\]/)
    const path = match ? match[1] : null
    if (!path) return
    setTravelOrderLoading(true)
    getSignedFileUrl(path)
      .then(url => setTravelOrderSignedUrl(url || ''))
      .catch(() => setTravelOrderSignedUrl(''))
      .finally(() => setTravelOrderLoading(false))
  }, [selectedPersonnel])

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

  const nonDirectors  = globalData.users.filter(u => u.Role !== 'Director' && u.AccountStatus === 'Active')
  const units         = [...new Set(nonDirectors.map(u => u.Unit || u.Office).filter(Boolean))]

  async function handleArchive(taskId, archived) {
    try {
      await toggleArchive(taskId, archived)
      await logHistory(taskId, archived ? 'Archived' : 'Restored', session?.Name || 'Records')
      await sync()
    } catch (error) { window.alert(error.message || 'Could not change the archive.') }
  }

  function toggleSelect(taskId) {
    setSelected(prev => prev.includes(taskId) ? prev.filter(id => id !== taskId) : [...prev, taskId])
  }

  async function handleBulkRestore() {
    setBulkLoading('restore')
    try {
      await restoreTasks(selected)
      await Promise.all(selected.map(id => logHistory(id, 'Restored', session?.Name || 'Records')))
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

  // Personnel grouped by availability status
  const personnelGroups = {
    Available:         nonDirectors.filter(u => normalizeStatus(u.Status) === 'Available'),
    'Official Travel': nonDirectors.filter(u => normalizeStatus(u.Status) === 'Official Travel'),
    'On Leave':        nonDirectors.filter(u => normalizeStatus(u.Status) === 'On Leave'),
  }

  const taskProps = {
    session, data: globalData, onEdit: setEditTask, onFile: setLightboxFile, onArchive: handleArchive,
    onChat: task => setChat({ taskId: task.TaskID, taskTitle: task.Title }),
  }

  return (
    <>
      <Workspace tab={tab} setTab={setTab} setDrawerOpen={setDrawerOpen}>

        {tab === 'monitor' && (
          <div className="work-page">
            <TaskHeading title="Task monitor" onDispatch={() => { setDrawerOpen(true); setPersonnelModalOpen(false); setSelectedPersonnel(null) }}>
              <Availability groups={personnelGroups} onOpen={nonDirectors.length ? () => setPersonnelModalOpen(true) : undefined} />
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
              onViewTask={(taskId, titleText) => {
                setTab('monitor')
                setFilterSearch(titleText.replace(/^\[\s*[^\]]+\s*\]\s*/, '').trim())
              }}
            />
          )}

          {/* ── PROFILE TAB ── */}
          {tab === 'announcements' && <AnnouncementsTab />}

          {tab === 'profile' && (
            <UserProfileTab onSettings={() => setTab('settings')} presence={presence} setPresence={setPresence} />
          )}

        </Workspace>

      {/* ── DISPATCH DRAWER ── */}
      {drawerOpen && (
        <>
          <div className="fixed inset-0 bg-black/40 z-40 backdrop-blur-sm" onClick={() => setDrawerOpen(false)} />
          <DialogSurface aria-label="Dispatch task" onDismiss={() => setDrawerOpen(false)} className="task-drawer fixed right-0 top-0 h-full w-full bg-white z-50 flex flex-col shadow-2xl">
            <div className="flex items-center gap-3 px-5 py-4 flex-shrink-0 bg-green-800">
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
            <div className="flex-1 overflow-y-auto p-5">
              <CreateTaskForm
                users={globalData.users}
                availabilitySchedules={globalData.availabilitySchedules || []}
                onSync={async () => { await sync() }}
                setDispatchConfirm={setDispatchConfirm}
                setPendingDispatch={setPendingDispatch}
                setPersonnelModalOpen={setPersonnelModalOpen}
                setSelectedPersonnel={setSelectedPersonnel}
                onCloseDrawer={() => setDrawerOpen(false)}
              />
            </div>
          </DialogSurface>
        </>
      )}

      {/* ── MODALS ── */}
      {chat        && <ChatModal      taskId={chat.taskId} taskTitle={chat.taskTitle} onClose={() => setChat(null)} onSync={sync} />}
      {editTask    && <EditTaskModal  task={editTask}      onClose={() => setEditTask(null)} onSync={sync} />}
      {lightboxFile && <Lightbox      file={lightboxFile}  onClose={() => setLightboxFile(null)} />}

      {/* ── PERSONNEL MODAL ── */}
      {personnelModalOpen && createPortal(
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={() => setPersonnelModalOpen(false)}>
          <DialogSurface aria-label="Personnel status" onDismiss={() => setPersonnelModalOpen(false)} className="bg-white rounded-xl shadow-2xl w-full max-w-2xl max-h-[80vh] flex flex-col overflow-hidden" onClick={e => e.stopPropagation()}>
            <div className="px-5 py-4 bg-green-900 text-white flex items-center justify-between">
              <span className="font-bold">Personnel Status</span>
              <button onClick={() => setPersonnelModalOpen(false)} aria-label="Close" className="grid h-9 w-9 place-items-center rounded-lg text-white hover:bg-white/10"><i className="bi bi-x-lg" /></button>
            </div>
            <div className="flex-1 overflow-y-auto p-5">
               {['Available', 'Official Travel', 'On Leave'].map(status => (
                 <div key={status} className="mb-6">
                   <h4 className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-3">{status} ({personnelGroups[status].length})</h4>
                   <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                     {personnelGroups[status].map(u => (
                       <div key={u.ID} className="flex items-center gap-3 p-3 bg-slate-50 rounded-lg border border-slate-200">
                         <div className="w-8 h-8 rounded-full bg-green-700 flex items-center justify-center text-white font-bold text-xs">
                           <Avatar name={u.Name} photo={u.ProfilePic} className="w-full h-full grid place-items-center" />
                         </div>
                         <div className="min-w-0 flex-1">
                           <p className="font-semibold text-slate-800 text-sm truncate">{u.Name}</p>
                           <p className="text-[10px] text-slate-500">{u.Unit || u.Office}</p>
                         </div>
                       </div>
                     ))}
                   </div>
                 </div>
               ))}
            </div>
          </DialogSurface>
        </div>,
        document.body
      )}

      <DispatchAvailabilityConfirm
        dispatchConfirm={dispatchConfirm}
        pendingDispatch={pendingDispatch}
        onCancel={cancelDispatch}
        onConfirm={confirmDispatch}
      />

      {deleteConfirm && createPortal(
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <DialogSurface aria-label="Confirm deletion" onDismiss={() => setDeleteConfirm(false)} className="bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden p-6 text-center">
            <i className="bi bi-trash3 text-red-500 text-4xl mb-4" />
            <h3 className="text-lg font-bold mb-2">Confirm Delete</h3>
            <p className="text-slate-600 text-sm mb-6">Permanently delete {selected.length} selected tasks?</p>
            <div className="flex gap-3">
              <button onClick={() => setDeleteConfirm(false)} className="flex-1 btn-secondary py-2">Cancel</button>
              <button onClick={handleBulkDelete} className="flex-1 bg-red-600 text-white rounded-lg font-bold py-2">Delete</button>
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
