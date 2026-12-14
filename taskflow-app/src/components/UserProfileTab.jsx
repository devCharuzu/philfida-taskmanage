import ProfilePhoto, { Avatar } from './ProfilePhoto'
import { staffAction } from '../lib/api'
import { useState, useEffect, lazy, Suspense } from 'react'
import { useStore } from '../store/useStore'
import { getSignedFileUrl, uploadFiles, stripStatusMarkers } from '../lib/api'
import PresenceToggle, { normalizeStatus } from './PresenceToggle'
import { logout } from '../lib/logout'
import { openFile } from '../lib/platform'
import { savePresenceSchedule } from '../lib/api'
import { LEAVE_TYPES, toPresenceScheduleRecord } from '../lib/availability'
import { checkAndApplyScheduledPresence } from './PersonalCalendarTab'
const LocationPicker = lazy(() => import('./LocationPicker'))

export default function UserProfileTab({ presence, setPresence, onSettings }) {
  const session = useStore(s => s.session)
  const setSession = useStore(s => s.setSession)
  const globalData = useStore(s => s.globalData)

  // Presence Reminders / Availability Schedule States
  const [reminders, setReminders] = useState([])
  const [editingReminder, setEditingReminder] = useState(null)
  const [editingFields, setEditingFields] = useState({
    travelActivity: '',
    travelLocation: '',
    travelLat: null,
    travelLng: null,
    leaveType: 'Sick Leave',
    leaveReason: '',
    time: '08:00',
    returnDate: '',
    returnTime: '17:00',
    attachments: ''
  })
  const [uploadingFiles, setUploadingFiles] = useState(false)

  useEffect(() => {
    if (!session?.ID) return
    const loadReminders = () => {
      const stored = localStorage.getItem(`philfida_calendar_reminders_${session.ID}`)
      if (stored) {
        try {
          setReminders(JSON.parse(stored))
        } catch (e) {
          console.error(e)
        }
      }
    }
    loadReminders()
    window.addEventListener('storage', loadReminders)
    window.addEventListener('presence-reminders-changed', loadReminders)
    return () => {
      window.removeEventListener('storage', loadReminders)
      window.removeEventListener('presence-reminders-changed', loadReminders)
    }
  }, [session?.ID])

  const saveReminders = (updated) => {
    setReminders(updated)
    if (session?.ID) {
      localStorage.setItem(`philfida_calendar_reminders_${session.ID}`, JSON.stringify(updated))
      window.dispatchEvent(new Event('storage'))
      window.dispatchEvent(new Event('presence-reminders-changed'))
    }
  }

  const handleEditActivePresenceClick = (statusData) => {
    const isTravel = statusData.type === 'Schedule Travel'
    
    // Find active reminder in reminders list to preserve original dates and times if possible
    const activeReminder = reminders.find(r => r.applied && (r.type === 'travel' || r.type === 'leave'))
    
    setEditingReminder(activeReminder || {
      id: 'active-status',
      type: isTravel ? 'travel' : 'leave',
      date: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' }), // fallback to today
      time: '08:00',
      attachments: statusData.attachments || ''
    })

    setEditingFields({
      travelActivity: isTravel ? statusData.title : '',
      travelLocation: isTravel ? statusData.location : '',
      travelLat: activeReminder?.travelLat ?? null,
      travelLng: activeReminder?.travelLng ?? null,
      leaveType: !isTravel ? statusData.title : 'Sick Leave',
      leaveReason: !isTravel ? statusData.reason : '',
      time: activeReminder?.time || '08:00',
      returnDate: activeReminder?.returnDate || new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' }),
      returnTime: activeReminder?.timeEnd || '17:00',
      attachments: statusData.attachments || ''
    })
  }

  const handleSavePresence = async () => {
    if (!editingReminder) return
    
    const isTravel = editingReminder.type === 'travel'
    const confirmed = window.confirm(`Note: Modifying your active ${isTravel ? 'Schedule Travel' : 'Leave'} details here will also update the corresponding calendar reminder on your Personal Calendar. Do you want to proceed?`)
    if (!confirmed) return

    // Update real scheduled reminder in the reminders list if it exists, or create/update based on active-status
    let updatedReminders = [...reminders]
    const targetId = editingReminder.id

    if (targetId !== 'active-status') {
      updatedReminders = reminders.map(r => {
        if (r.id === targetId) {
          const startDateTime = `${r.date}T${editingFields.time}`
          const manilaNowStr = new Date().toLocaleString('sv', { timeZone: 'Asia/Manila' }).replace(' ', 'T')
          const isTriggered = manilaNowStr >= startDateTime || r.applied
          
          return {
            ...r,
            title: isTravel 
              ? `Official Travel: ${editingFields.travelActivity} at ${editingFields.travelLocation}`
              : `On Leave: ${editingFields.leaveType} — ${editingFields.leaveReason}`,
            time: editingFields.time,
            timeEnd: editingFields.returnTime,
            travelActivity: isTravel ? editingFields.travelActivity : undefined,
            travelLocation: isTravel ? editingFields.travelLocation : undefined,
            travelLat: isTravel ? (editingFields.travelLat ?? null) : undefined,
            travelLng: isTravel ? (editingFields.travelLng ?? null) : undefined,
            leaveType: !isTravel ? editingFields.leaveType : undefined,
            leaveReason: !isTravel ? editingFields.leaveReason : undefined,
            returnDate: editingFields.returnDate,
            attachments: editingFields.attachments,
            applied: isTriggered
          }
        }
        return r
      })
    } else {
      // Find if we have any existing travel/leave reminder of the same type
      const existingIdx = reminders.findIndex(r => r.applied && r.type === editingReminder.type)
      const dateStr = editingReminder.date || new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' })
      const itemToSave = {
        id: 'active-' + editingReminder.type + '-' + Date.now(),
        title: isTravel 
          ? `Official Travel: ${editingFields.travelActivity} at ${editingFields.travelLocation}`
          : `On Leave: ${editingFields.leaveType} — ${editingFields.leaveReason}`,
        notes: isTravel 
          ? `Official Travel schedule. Start: ${dateStr} ${editingFields.time}. Return: ${editingFields.returnDate} ${editingFields.returnTime}.`
          : `Leave schedule. Start: ${dateStr} ${editingFields.time}. Return: ${editingFields.returnDate} ${editingFields.returnTime}.`,
        date: dateStr,
        time: editingFields.time,
        timeEnd: editingFields.returnTime,
        color: isTravel ? 'blue' : 'red',
        type: editingReminder.type,
        travelActivity: isTravel ? editingFields.travelActivity : undefined,
        travelLocation: isTravel ? editingFields.travelLocation : undefined,
        travelLat: isTravel ? (editingFields.travelLat ?? null) : undefined,
        travelLng: isTravel ? (editingFields.travelLng ?? null) : undefined,
        leaveType: !isTravel ? editingFields.leaveType : undefined,
        leaveReason: !isTravel ? editingFields.leaveReason : undefined,
        returnDate: editingFields.returnDate,
        attachments: editingFields.attachments,
        applied: true
      }
      if (existingIdx >= 0) {
        updatedReminders[existingIdx] = itemToSave
      } else {
        updatedReminders.push(itemToSave)
      }
    }
    const changed = updatedReminders.find(item => !reminders.includes(item))
    if (!changed) { window.alert('Schedule unavailable. Refresh your profile.'); return }
    try {
      await savePresenceSchedule(session.ID, toPresenceScheduleRecord(changed))
      changed.shared = true
      saveReminders(updatedReminders)
      await checkAndApplyScheduledPresence(session.ID)
      setPresence(useStore.getState().session?.Status || 'Available')
      setEditingReminder(null)
      window.dispatchEvent(new Event('taskflow-sync'))
    } catch (error) {
      window.alert(error.message || 'Could not save availability.')
    }
  }

  const handleEditFileChange = async (e) => {
    const files = e.target.files
    if (!files || files.length === 0) return
    setUploadingFiles(true)
    try {
      const paths = await uploadFiles(files)
      if (paths) {
        setEditingFields(prev => ({
          ...prev,
          attachments: prev.attachments ? `${prev.attachments}|${paths}` : paths
        }))
      }
    } catch (err) {
      alert(`Upload failed: ${err.message}`)
    } finally {
      setUploadingFiles(false)
    }
  }

  const handleRemoveEditAttachment = (pathToRemove) => {
    const updated = editingFields.attachments.split('|').filter(p => p !== pathToRemove).join('|')
    setEditingFields(prev => ({
      ...prev,
      attachments: updated
    }))
  }

  const director = globalData.users.find(u => u.Role === 'Director')
  const [dirSignedUrl, setDirSignedUrl] = useState('')
  const [loadingDirUrl, setLoadingDirUrl] = useState(false)

  useEffect(() => {
    if (!director?.Status) return
    const fileMatch = director.Status.match(/\[TO:(.*?)\]/)
    const rawUrl = fileMatch ? fileMatch[1] : null
    if (rawUrl) {
      setLoadingDirUrl(true)
      getSignedFileUrl(rawUrl)
        .then(url => { setDirSignedUrl(url); setLoadingDirUrl(false) })
        .catch(() => setLoadingDirUrl(false))
    } else {
      setDirSignedUrl('')
    }
  }, [director?.Status])

  async function savePhoto(photo) {
    const id = session.ID
    await staffAction('profile-photo', { photo })
    const current = useStore.getState()
    if (current.session?.ID !== id) return
    current.updateSession({ ProfilePic: photo })
    current.setGlobalData(data => ({ ...data, users: data.users.map(user => user.ID === id ? { ...user, ProfilePic: photo } : user) }))
    window.dispatchEvent(new Event('taskflow-sync'))
  }
  async function answerEmail(accept) {
    try {
      await staffAction('email-answer', { accept, address: session.emailChange })
      if (accept) return logout()
      const { emailChange, ...profile } = session
      setSession(profile)
    } catch (err) { window.alert(err.message || 'Could not confirm this request.') }
  }

  return (
    <div className="profile-view flex flex-col h-full">
      <div className="overflow-y-auto flex-1 custom-scrollbar">
        <div className="profile-wrap">
          <header className="profile-top">
            <h1>My profile</h1>
            <button className="profile-settings" data-tour="settings" onClick={onSettings}>
              <i className="bi bi-gear" aria-hidden="true" /> Settings
            </button>
          </header>
              {Object.hasOwn(session, 'emailChange') && <section className="my-3 rounded-xl bg-amber-50 p-3 text-sm">
                <strong>Confirm email change</strong>
                <p>Your regional administrator requested {session.emailChange ? 'a change to ' + session.emailChange : 'removal of your address'}. Approve only if this is your request. You will need to sign in again.</p>
                <button className="btn-primary" onClick={() => answerEmail(true)}>Approve change</button>
                <button className="ml-3" onClick={() => answerEmail(false)}>Decline</button>
              </section>}
          <div className="profile-grid">
            <section className="profile-card identity-card" aria-label="Account">
              <div className="profile-portrait" data-tour="profile-photo">
                <ProfilePhoto name={session.Name} photo={session.ProfilePic} onSave={savePhoto} />
              </div>
              <div className="profile-name">
                <h2>{session.Name}</h2>
                <span>{session.Role}</span>
              </div>
              <dl className="profile-info">
                {[
                  ['person-badge', 'Designation', session.Designation],
                  ['envelope', 'Email', session.Email],
                  ['building', 'Unit / Office', session.Unit || session.Office],
                  ['geo-alt', 'Region', session.Region],
                ].map(([icon,label,value]) => <div key={label}>
                  <dt><i className={'bi bi-'+icon} aria-hidden="true" />{label}</dt>
                  <dd>{value || 'Not set'}</dd>
                </div>)}
              </dl>
              <div className="profile-account-actions">
                <button onClick={onSettings}><i className="bi bi-pencil-square" aria-hidden="true" />Edit details</button>
                <button onClick={() => logout()}><i className="bi bi-box-arrow-right" aria-hidden="true" />Sign out</button>
              </div>
            </section>
            <div className="profile-availability">
              <section className="profile-card">
                <div className="profile-card-title">
                  <h3>My availability</h3>
                </div>
                <div className="availability-body">
                <PresenceToggle onSync={() => window.dispatchEvent(new Event('taskflow-sync'))} value={presence} userId={session?.ID} onChange={setPresence} size="large" />

                {(() => {
                  const statusData = (() => {
                    if (!presence || presence === 'Available') return null
                    const fileMatch = presence.match(/\[TO:(.*?)\]/)
                    const fileUrl = fileMatch ? fileMatch[1] : null
                    const attachments = fileUrl || ''
                    const cleanStr = stripStatusMarkers(presence)

                    if (cleanStr.startsWith('Official Travel — ')) {
                      const content = cleanStr.replace('Official Travel — ', '')
                      const dateMatch = content.match(/\((.*?)\)$/)
                      const dates = dateMatch ? dateMatch[1] : ''
                      const rest = content.replace(/\s*\(.*?\)$/, '')
                      const parts = rest.split(' at ')
                      return { type: 'Schedule Travel', title: parts[0], location: parts[1] || '', dates, fileUrl, attachments }
                    }

                    if (cleanStr.startsWith('On Leave — ')) {
                      const content = cleanStr.replace('On Leave — ', '')
                      const dateMatch = content.match(/\((.*?)\)$/)
                      const dates = dateMatch ? dateMatch[1] : ''
                      const rest = content.replace(/\s*\(.*?\)$/, '')
                      const parts = rest.split(': ')
                      return { type: 'Schedule Leave', title: parts[0], reason: parts[1] || '', dates, fileUrl, attachments }
                    }

                    return { type: 'Away', title: cleanStr, fileUrl, attachments }
                  })()

                  if (!statusData) return null

                  const statusTheme = statusData.type === 'Schedule Travel'
                    ? {
                        bg: 'bg-blue-50/50 border-blue-200',
                        buttonClass: 'bg-blue-600 hover:bg-blue-700',
                        labelClass: 'text-blue-600'
                      }
                    : statusData.type === 'Schedule Leave'
                    ? {
                        bg: 'bg-rose-50/50 border-rose-200',
                        buttonClass: 'bg-rose-600 hover:bg-rose-700',
                        labelClass: 'text-rose-600'
                      }
                    : {
                        bg: 'bg-slate-50 border-slate-200',
                        buttonClass: 'bg-slate-900 hover:bg-slate-800',
                        labelClass: 'text-slate-500'
                      }

                  return (
                    <div className={`flex flex-col gap-3 rounded-xl border p-3.5 ${statusTheme.bg}`}>
                      <div>
                        <p className={`mb-0 text-[10px] font-semibold uppercase tracking-wider ${statusTheme.labelClass}`}>
                          {statusData.type}
                        </p>
                        <p className="mb-0 mt-1 text-sm font-semibold leading-snug text-slate-800">{statusData.title}</p>

                        <dl className="mt-3 grid grid-cols-2 gap-4 border-t border-slate-200/70 pt-3">
                          <div className="min-w-0">
                            <dt className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                              {statusData.type === 'Schedule Travel' ? 'Location' : 'Reason'}
                            </dt>
                            <dd className="m-0 mt-1 text-[13px] font-semibold leading-snug text-slate-700">
                              {(statusData.type === 'Schedule Travel' ? statusData.location : statusData.reason) || '—'}
                            </dd>
                          </div>
                          <div className="min-w-0">
                            <dt className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Effective</dt>
                            <dd className="m-0 mt-1 text-[13px] font-semibold leading-snug text-slate-700">{statusData.dates || '—'}</dd>
                          </div>
                        </dl>
                      </div>

                      {/* Display attached documents with signed links */}
                      {statusData.attachments && (
                        <div className="pt-4 border-t border-slate-200/60">
                          <span className={`text-[9px] font-bold uppercase tracking-wider block mb-2 ${statusTheme.labelClass}`}>Attached Files / Travel Orders</span>
                          <div className="flex flex-wrap gap-1.5">
                            {statusData.attachments.split('|').map((path, idx) => (
                              <SignedAttachmentLink key={idx} path={path} />
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Edit Details & Attachments Button */}
                      <div className="pt-3 border-t border-slate-200/60">
                        <button
                          type="button"
                          onClick={() => handleEditActivePresenceClick(statusData)}
                          className={`w-full flex items-center justify-center gap-2 py-2.5 active:scale-[0.98] text-white text-xs font-semibold rounded-xl transition-all shadow-sm ${statusTheme.buttonClass}`}
                        >
                          <i className="bi bi-pencil-square" />
                          Edit Details & Attached Files
                        </button>
                      </div>
                    </div>
                  )
                })()}
                </div>
              </section>
            {session?.Role !== 'Director' && director && (
              <div className="profile-card director-card">
                <div className="profile-card-title">
                  <h3 className="mb-0 text-[11px] font-bold uppercase tracking-wider text-slate-500">Director&apos;s availability</h3>
                </div>

                <div className="director-summary">
                  {/* Director status summary */}
                  <div className="flex flex-wrap items-center gap-3 min-w-0">
                    <Avatar photo={director.ProfilePic} name={director.Name} />
                    <div className="min-w-0 flex-auto">
                      <p className="mb-0 truncate text-sm font-bold leading-tight tracking-tight text-slate-900">{director.Name}</p>
                      <p className="mb-0 mt-1 text-[11px] text-slate-500 leading-tight">Approving Director</p>
                    </div>
                    <span
                      className={`inline-flex flex-shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1
                        ${normalizeStatus(director.Status) === 'Available'
                          ? 'bg-emerald-50 text-emerald-700 ring-emerald-200'
                          : normalizeStatus(director.Status) === 'Official Travel'
                            ? 'bg-blue-50 text-blue-700 ring-blue-200'
                            : 'bg-rose-50 text-rose-700 ring-rose-200'
                        }`}
                      aria-label={`Director status: ${normalizeStatus(director.Status) === 'Official Travel' ? 'Schedule Travel' : normalizeStatus(director.Status) === 'On Leave' ? 'Schedule Leave' : normalizeStatus(director.Status)}`}
                    >
                      <span className={`h-1.5 w-1.5 rounded-full
                        ${normalizeStatus(director.Status) === 'Available' ? 'bg-emerald-500'
                          : normalizeStatus(director.Status) === 'Official Travel' ? 'bg-blue-500' : 'bg-rose-500'}`}
                        aria-hidden="true" />
                      {normalizeStatus(director.Status) === 'Official Travel' ? 'Schedule Travel' : normalizeStatus(director.Status) === 'On Leave' ? 'Schedule Leave' : normalizeStatus(director.Status)}
                    </span>
                  </div>

                  {director.Status && director.Status !== 'Available' ? (() => {
                    const statusData = (() => {
                      const fileMatch = director.Status.match(/\[TO:(.*?)\]/)
                      const fileUrl = fileMatch ? fileMatch[1] : null
                      const cleanStr = stripStatusMarkers(director.Status)

                      if (cleanStr.startsWith('Official Travel — ')) {
                        const content = cleanStr.replace('Official Travel — ', '')
                        const dateMatch = content.match(/\((.*?)\)$/)
                        const dates = dateMatch ? dateMatch[1] : ''
                        const rest = content.replace(/\s*\(.*?\)$/, '')
                        const parts = rest.split(' at ')
                        return { type: 'Schedule Travel', title: parts[0], location: parts[1] || '', dates, fileUrl }
                      }

                      if (cleanStr.startsWith('On Leave — ')) {
                        const content = cleanStr.replace('On Leave — ', '')
                        const dateMatch = content.match(/\((.*?)\)$/)
                        const dates = dateMatch ? dateMatch[1] : ''
                        const rest = content.replace(/\s*\(.*?\)$/, '')
                        const parts = rest.split(': ')
                        return { type: 'Schedule Leave', title: parts[0], reason: parts[1] || '', dates, fileUrl }
                      }

                      return { type: 'Away', title: cleanStr, fileUrl }
                    })()

                    const dirTheme = statusData.type === 'Schedule Travel'
                      ? {
                          blockBg: 'bg-blue-50/50 border-blue-200',
                          labelColor: 'text-blue-600'
                        }
                      : statusData.type === 'Schedule Leave'
                      ? {
                          blockBg: 'bg-rose-50/50 border-rose-200',
                          labelColor: 'text-rose-600'
                        }
                      : {
                          blockBg: 'bg-slate-50 border-slate-200',
                          labelColor: 'text-slate-500'
                        }

                    return (
                      <div className="space-y-4" role="region" aria-label={`Director ${statusData.type} details`}>
                        <div className={`rounded-xl border p-3.5 ${dirTheme.blockBg}`}>
                          <p className={`mb-0 text-[10px] font-semibold uppercase tracking-wider ${dirTheme.labelColor}`}>
                            {statusData.type}
                          </p>
                          <p className="mb-0 mt-1 text-sm font-semibold leading-snug text-slate-800">{statusData.title}</p>

                          <dl className="mt-3 grid grid-cols-2 gap-4 border-t border-slate-200/70 pt-3">
                            <div className="min-w-0">
                              <dt className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                {statusData.type === 'Schedule Travel' ? 'Location' : 'Reason'}
                              </dt>
                              <dd className="m-0 mt-1 text-[13px] font-semibold leading-snug text-slate-700">{statusData.location || statusData.reason || '—'}</dd>
                            </div>
                            <div className="min-w-0">
                              <dt className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Duration</dt>
                              <dd className="m-0 mt-1 text-[13px] font-semibold leading-snug text-slate-700">{statusData.dates || '—'}</dd>
                            </div>
                          </dl>
                        </div>

                        {statusData.fileUrl && (
                          <div className="flex gap-2">
                            <button 
                              onClick={() => dirSignedUrl && openFile(dirSignedUrl)}
                              disabled={!dirSignedUrl}
                              className={`flex-1 flex items-center justify-center gap-2 py-3 px-4 border text-xs font-semibold rounded-xl transition-all shadow-sm
                                ${dirSignedUrl 
                                  ? 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50 hover:border-slate-300 active:scale-[0.98]' 
                                  : 'bg-slate-50 border-slate-100 text-slate-300 cursor-not-allowed'
                                }`}
                              aria-label={loadingDirUrl ? 'Loading travel order' : 'View travel order document'}
                            >
                              {loadingDirUrl ? (
                                <span className="w-3.5 h-3.5 border-2 border-slate-300 border-t-slate-500 rounded-full animate-spin" aria-hidden="true" />
                              ) : (
                                <>
                                  <i className="bi bi-file-earmark-text text-slate-500" aria-hidden="true" />
                                  View Travel Order
                                </>
                              )}
                            </button>
                          </div>
                        )}
                      </div>
                    )
                  })() : null}
                </div>
              </div>
            )}
            </div>
          </div>
        </div>
      </div>

      {/* ── Edit Presence Modal ── */}
      {editingReminder && (() => {
        const isTravel = editingReminder.type === 'travel'
        
        // Setup context-aware color themes
        const subtitleText = isTravel ? 'text-blue-100/80' : 'text-red-100/80'
        const borderFocus = isTravel 
          ? 'focus:border-blue-400 focus:ring-blue-400/20' 
          : 'focus:border-red-400 focus:ring-red-400/20'
          
        const uploadHover = isTravel 
          ? 'hover:border-blue-400 hover:bg-blue-50/20 hover:text-blue-800' 
          : 'hover:border-red-400 hover:bg-red-50/20 hover:text-red-800'

        const saveButtonBg = isTravel 
          ? 'bg-blue-600 hover:bg-blue-700 shadow-blue-100' 
          : 'bg-red-600 hover:bg-red-700 shadow-red-100'

        const fileIconColor = isTravel ? 'text-blue-600' : 'text-red-600'

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in">
            <div className="bg-white border border-slate-100 rounded-2xl shadow-2xl max-w-md w-full overflow-hidden animate-in-up">
              
              {/* Modal Header — same pattern as the Travel/Leave/Settings modals */}
              <div className={`flex items-center gap-3 px-6 py-4 rounded-t-2xl ${isTravel ? 'bg-blue-700' : 'bg-red-700'}`}>
                <div className="w-9 h-9 bg-white/15 rounded-lg flex items-center justify-center flex-shrink-0">
                  <i className={`bi ${isTravel ? 'bi-airplane-fill' : 'bi-calendar-event-fill'} text-white text-base`} aria-hidden="true" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="mb-0 text-white font-semibold text-[15px] leading-tight tracking-tight">Edit availability</p>
                  <p className={`mb-0 mt-0.5 text-[11px] font-medium leading-tight ${subtitleText}`}>
                    {isTravel ? 'Schedule Travel' : 'Schedule Leave'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingReminder(null)}
                  aria-label="Close"
                  className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg text-white/70 transition-colors hover:bg-white/15 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
                >
                  <i className="bi bi-x-lg text-sm" />
                </button>
              </div>

              {/* Modal Body */}
              <div className="p-6 space-y-4 max-h-[70vh] overflow-y-auto">
                
                {/* Form Fields */}
                {isTravel ? (
                  <>
                    <div className="space-y-1.5">
                      <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest">Travel Purpose / Activity</label>
                      <input
                        type="text"
                        className={`w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs font-semibold ${borderFocus} outline-none`}
                        placeholder="e.g. Regional Inspection, Conference"
                        value={editingFields.travelActivity}
                        onChange={e => setEditingFields(prev => ({ ...prev, travelActivity: e.target.value }))}
                      />
                    </div>
                    <Suspense fallback={
                      <div className="space-y-1.5">
                        <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest">Location / Venue</label>
                        <div className="h-[60px] rounded-xl border border-slate-200 bg-slate-50 animate-pulse" />
                      </div>
                    }>
                      <LocationPicker
                        value={editingFields.travelLocation}
                        initialCoords={editingFields.travelLat != null && editingFields.travelLng != null
                          ? { lat: editingFields.travelLat, lng: editingFields.travelLng } : null}
                        onChange={({ address, lat, lng }) => setEditingFields(prev => ({
                          ...prev, travelLocation: address, travelLat: lat, travelLng: lng,
                        }))}
                      />
                    </Suspense>
                  </>
                ) : (
                  <>
                    <div className="space-y-1.5">
                      <label htmlFor="profile-leave-type" className="block text-[10px] font-black text-slate-400 uppercase tracking-widest">Leave Type</label>
                      <select id="profile-leave-type"
                        className={`w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs font-semibold ${borderFocus} outline-none appearance-none`}
                        value={editingFields.leaveType}
                        onChange={e => setEditingFields(prev => ({ ...prev, leaveType: e.target.value }))}
                      >
                        {LEAVE_TYPES.map(type => <option key={type}>{type}</option>)}
                        <option value="Maternity/Paternity Leave">Maternity/Paternity Leave</option>
                        <option value="Special Privilege Leave">Special Privilege Leave</option>
                        <option value="Forced Leave">Forced Leave</option>
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest">Leave Reason / Description</label>
                      <input
                        type="text"
                        className={`w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs font-semibold ${borderFocus} outline-none`}
                        placeholder="e.g. Medical Checkup, Family Event"
                        value={editingFields.leaveReason}
                        onChange={e => setEditingFields(prev => ({ ...prev, leaveReason: e.target.value }))}
                      />
                    </div>
                  </>
                )}

                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest">Start Time</label>
                    <input
                      type="time"
                      className={`w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs font-semibold ${borderFocus} outline-none`}
                      value={editingFields.time}
                      onChange={e => setEditingFields(prev => ({ ...prev, time: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest">Return Date</label>
                    <input
                      type="date"
                      className={`w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs font-semibold ${borderFocus} outline-none`}
                      value={editingFields.returnDate}
                      onChange={e => setEditingFields(prev => ({ ...prev, returnDate: e.target.value }))}
                    />
                  </div>
                </div>

                {/* Attachments Section */}
                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest">Attached Files / Travel Orders</label>
                  
                  {/* Upload Button */}
                  <div className="flex items-center gap-3">
                    <label className={`flex-1 flex flex-col items-center justify-center border border-dashed border-slate-200 ${uploadHover} bg-slate-50/50 rounded-xl p-3.5 cursor-pointer transition-colors group`}>
                      <i className="bi bi-cloud-arrow-up text-lg text-slate-400 group-hover:text-inherit mb-1" />
                      <span className="text-[10px] font-bold text-slate-500 group-hover:text-inherit uppercase tracking-wide">
                        {uploadingFiles ? 'Uploading...' : 'Choose File(s)'}
                      </span>
                      <input
                        type="file"
                        multiple
                        className="hidden"
                        onChange={handleEditFileChange}
                        disabled={uploadingFiles}
                      />
                    </label>
                  </div>

                  {/* List of attachments */}
                  {editingFields.attachments && (
                    <div className="space-y-1.5 mt-2.5">
                      {editingFields.attachments.split('|').map((path, idx) => {
                        const name = path.split('/').pop().replace(/^\d+_[a-z0-9]+_/i, '')
                        return (
                          <div key={idx} className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-xl p-2 group/file">
                            <span className="text-[10px] font-bold text-slate-600 truncate max-w-[200px] flex items-center gap-1.5">
                              <i className={`bi bi-file-earmark-fill ${fileIconColor}`} />
                              {name}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleRemoveEditAttachment(path)}
                              className="text-slate-400 hover:text-red-600 text-xs p-1 select-none font-bold font-mono"
                            >
                              &times;
                            </button>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>

              </div>

              {/* Modal Footer */}
              <div className="bg-slate-50 border-t border-slate-100 px-6 py-4 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingReminder(null)}
                  className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 text-xs font-black uppercase rounded-xl transition-all"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSavePresence}
                  className={`px-4 py-2 ${saveButtonBg} text-white text-xs font-black uppercase rounded-xl shadow-md transition-all flex items-center gap-1.5 active:scale-95`}
                >
                  <i className="bi bi-check-circle" /> Save Changes
                </button>
              </div>

            </div>
          </div>
        )
      })()}

    </div>
  )
}

function SignedAttachmentLink({ path }) {
  const [url, setUrl] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    const fetchUrl = async () => {
      try {
        const signed = await getSignedFileUrl(path)
        if (active) {
          setUrl(signed)
          setLoading(false)
        }
      } catch (e) {
        if (active) setLoading(false)
      }
    }
    fetchUrl()
    return () => { active = false }
  }, [path])

  if (loading) {
    return (
      <span className="inline-flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 text-[9px] font-black text-slate-400 uppercase select-none">
        <span className="w-2.5 h-2.5 border-2 border-slate-300 border-t-slate-500 rounded-full animate-spin" />
        Loading...
      </span>
    )
  }
  if (!url) {
    return (
      <span className="inline-flex items-center gap-1 bg-red-50 border border-red-100 rounded-lg px-2.5 py-1 text-[9px] font-black text-red-600 uppercase select-none">
        <i className="bi bi-exclamation-triangle-fill text-red-600" />
        Broken link
      </span>
    )
  }

  const filename = path.split('/').pop().replace(/^\d+_[a-z0-9]+_/i, '')
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1.5 bg-green-50/60 hover:bg-green-50 border border-green-100 rounded-lg px-2.5 py-1 text-[9px] font-black text-green-800 uppercase transition-all hover:border-green-300 active:scale-95"
    >
      <i className="bi bi-file-earmark-arrow-down text-green-700 text-xs" />
      <span className="truncate max-w-[120px]">{filename}</span>
    </a>
  )
}
