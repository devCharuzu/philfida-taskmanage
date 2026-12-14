import { refreshQueue, singleFlight, submitDraft } from './requests'
import { administratorID } from './administrator'
import { GOOGLE_REQUEST, completeGoogle, submitAccount, takeGoogleRequest } from './enrollment'
import { activeSchedule, taskDeadline } from './calendar'
import { staffFilePath } from './staffFetch'
import { Browser } from '@capacitor/browser'
import { android, pilot, site, callback } from './platform'
import { credentials, storeAccess, forgetAccess, flushRevocations } from './access'
import { supabase } from './supabase'
import { useStore } from '../store/useStore'

const REGIONS = [
  'Region I',
  'Region IV',
  'Region V',
  'Region VI',
  'Region VII',
  'Region VIII',
  'Region IX',
  'Region X',
  'Region XI',
  'Region XIII',
]

export { UNITS, OFFICES } from './staffLocations'
export { REGIONS }

const MISSING_PRESENCE_SCHEDULE_RPC_MESSAGE = 'Shared schedule database update is missing. Apply migration 20261013040000_shared_presence_schedules.sql and the TaskFlow Android migration, then retry after the schema cache reloads.'

function isMissingPresenceScheduleRpc(error) {
  return error?.code === 'PGRST202'
    || error?.code === '42883'
    || /user_(get|save|cancel)_presence_schedule.*(not found|schema cache)/i.test(error?.message || '')
}

function normalizePresenceScheduleError(error) {
  if (isMissingPresenceScheduleRpc(error)) {
    return new Error(MISSING_PRESENCE_SCHEDULE_RPC_MESSAGE)
  }
  return error
}

async function getSharedPresenceSchedules(userId) {
  if (!userId) return []
  const { data, error } = await staffRequest('schedules')
  if (error) {
    // Let app pages continue to load before the local migration has been
    // applied; schedule writes still report a clear error until then.
    if (isMissingPresenceScheduleRpc(error)) return []
    throw error
  }
  return data || []
}

// ── FILE UPLOAD ────────────────────────────────────────────
// H8 FIX: Bucket is private, so use createSignedUrl (1 hour expiry) instead of getPublicUrl
export async function uploadFiles(fileList) {
  if (!fileList || fileList.length === 0) return ''
  const urls = await Promise.all(
    Array.from(fileList).map(async (file) => {
      // Validate file size — reject files over 50 MB (L8 fix)
      if (file.size > 50 * 1024 * 1024) throw new Error(`File "${file.name}" exceeds 50 MB limit.`)
      const path = staffFilePath(useStore.getState().session?.ID, file, pilot)
      const { error } = await supabase.storage
        .from('taskflow-files')
        .upload(path, file, { upsert: false })
      if (error) throw error
      // Store the path itself; generate signed URLs on read via getSignedUrl()
      return path
    })
  )
  return urls.join('|')
}

// Generate a temporary signed URL from a stored path (valid 1 hour)
export async function getSignedFileUrl(path) {
  if (!path) return ''
  // If it's already a full URL (legacy data), return as-is
  if (path.startsWith('http')) return path
  const { data, error } = await supabase.storage
    .from('taskflow-files')
    .createSignedUrl(path, 3600)
  if (error) { console.warn('Failed to sign URL:', path, error); return '' }
  return data.signedUrl
}

// ── AUTH ───────────────────────────────────────────────────
// C3 FIX: getAllUsers still exists for director admin use (UserManagement),
// but login now uses loginUser() which only returns a single user matched by ID.
export async function getAllUsers() {
  // Never '*' — that would include Password. See SECURITY-lock-passwords.sql.
  const { data, error } = await supabase.from('Users').select('ID, Name, Email, Role, Unit, Office, Designation, ProfilePic, Status, AccountStatus, CreatedAt, UpdatedAt, Region')
  if (error) throw error
  return data
}

const once = singleFlight()
function staffRequest(action, input = {}) {
  const token = credentials()
  return once(token, [action, input], () =>
    supabase.rpc('taskflow_session', { p_token: token, p_action: action, p_input: input }))
}

export async function staffAction(action, input) {
  const { data, error } = await staffRequest(action, input)
  if (error) throw error
  return data
}

async function submit(action, input, request = null) {
  const token = credentials()
  const { data, error } = await supabase.rpc('taskflow_submit', {
    p_action: action, p_input: input, p_request: request,
  })
  if (error) throw error
  if (!data || (!data.replayed && !Array.isArray(data.notifications))) throw Error('Unexpected submission response.')
  // Bound optional browser pushes. The inbox, task history and Android queue
  // are already committed together by the database.
  const ids = [...(data.notifications || [])]
  async function deliver() {
    while (ids.length && token === credentials()) await deliverPush(ids.shift())
  }
  for (let i = 0; i < 4 && ids.length; i++) void deliver()
}

function sendDraft(ref, action, draft, prepare) {
  const token = credentials()
  return submitDraft(ref, token, draft, prepare, async (input, id) => {
    if (!token || token !== credentials()) throw Error('Sign in again.')
    await submit(action, input, id)
    return input
  })
}

export async function feedback(action, input = {}, retry = {}) {
  if (!pilot && action === 'send') {
    await sendDraft(retry, 'feedback', input, () => input)
    return
  }
  const { data, error } = await supabase.rpc('taskflow_feedback', {
    p_token: credentials(), p_action: action, p_input: input,
  })
  if (error) throw error
  return data
}

async function startSession(id, password, region) {
  const admin = administratorID(id)
  const { data, error } = await supabase.rpc(admin ? 'taskflow_admin_login' : 'taskflow_login', {
    p_id: admin || id, p_password: password, p_region: region,
  })
  if (error) throw Error('Staff sign-in is unavailable. Please try again or contact support.')
  if (data.error) return data
  if (credentials()) await forgetAccess()
  await storeAccess(data)
  void flushRevocations(supabase).catch(() => {})
  try {
    const user = await staffAction('profile')
    if (user?.AccountStatus !== 'Active' || user.authMethod !== (id === null ? 'google' : 'manual')) {
      throw Error('Account verification failed.')
    }
    return { user }
  } catch (error) {
    await forgetAccess()
    void flushRevocations(supabase).catch(() => {})
    throw error
  }
}

export async function loginUser(userId, password, region) {
  // A previous Google login must never authorize a manual director action.
  googleRequests().removeItem(GOOGLE_REQUEST)
  const { error } = await supabase.auth.signOut({ scope: 'local' })
  if (error) throw Error('Could not close the previous sign-in. Please reconnect and try again.')
  return startSession(String(userId).trim(), password, region || null)
}

export function registerUser(details) {
  return submitAccount(supabase, details)
}

/** True when Supabase Auth has a JWT (e.g. Google). Manual Personnel-ID login has no Auth session — director actions need RPC + password. */
export async function hasSupabaseAuthSession() {
  const { data: { session } } = await supabase.auth.getSession()
  return useStore.getState().session?.authMethod === 'google' && !!session?.user
}

export async function updateUserAccountStatus(userId, status, actorDirectorId, directorPassword = '') {
  return staffAction('account-status', { userId, status, confirm: directorPassword })
}

export async function updateUserRole(userId, role, unit, actorDirectorId, directorPassword = '', details = {}) {
  return staffAction('account-edit', { ...details, userId, role, unit, confirm: directorPassword })
}


// ── DATA FETCH ─────────────────────────────────────────────
const refresh = refreshQueue()
// The cache follows the lifetime of the current workspace, never local storage.
const snapshots = new WeakMap()

export function getData(userId, region = 'Region I') {
  const token = credentials()
  return refresh(JSON.stringify([token, userId, region]), async () => {
    if (token !== credentials()) throw Error('Session changed.')
    if (pilot) return legacyData(userId, region)
    const previous = snapshots.get(useStore.getState().globalData.tasks)
    const cached = previous?.token === token ? previous : null
    const { data, error } = await supabase.rpc('taskflow_snapshot', { p_revision: cached?.revision ?? null })
    if (error) throw error
    if (token !== credentials()) throw Error('Session changed.')
    const raw = data?.data ?? (cached && data?.revision === cached.revision ? cached.raw : null)
    if (!data?.revision || !['tasks','users','comments','history','notifications','availabilitySchedules']
      .every(key => Array.isArray(raw?.[key]))) throw Error('Incomplete workspace refresh.')
    snapshots.set(raw.tasks, { token, revision: data.revision, raw })
    return { ...raw, users: scheduledRoster(raw.users, raw.availabilitySchedules) }
  })
}

// Older pilot databases do not have the production RPC.
async function allPages(query) {
  const rows = []
  for (;;) {
    const { data, error } = await query().range(rows.length, rows.length + 999)
    if (error) throw error
    rows.push(...data)
    if (data.length < 1000) return { data: rows }
  }
}

async function legacyData(userId, region) {
  const [tasks, users, comments, notifications, history, availability] = await Promise.all([
    allPages(() => supabase.from('Tasks').select('*').eq('Region', region).order('CreatedAt', { ascending: true }).order('TaskID')),
    allPages(() => supabase.from('Users').select('ID, Name, Email, Role, Unit, Office, Designation, ProfilePic, Status, AccountStatus, CreatedAt, UpdatedAt, Region').eq('Region', region).order('ID')),
    allPages(() => supabase.from('Comments').select('*').order('ID', { ascending: true })),
    userId
      ? supabase.from('Notifications').select('*')
          .eq('UserID', userId)
          .order('ID', { ascending: false })
          .limit(20)
      : Promise.resolve({ data: [] }),
    allPages(() => supabase.from('TaskHistory').select('*').order('CreatedAt', { ascending: true }).order('ID')),
    getSharedPresenceSchedules(userId),
  ])

  const failedQuery = [tasks, users, comments, notifications, history].find(({ error }) => error)
  if (failedQuery) throw failedQuery.error

  return {
    tasks:         tasks.data         || [],
    users:         scheduledRoster(users.data || [], availability || []),
    comments:      comments.data      || [],
    notifications: notifications.data || [],
    history:       history.data       || [],
    availabilitySchedules: availability || [],
  }
}

// A dispatcher's view must reflect an active window even if the employee's
// phone is offline. The owner still persists the transition on the next sync.
function scheduledRoster(users, schedules) {
  const byUser = new Map()
  for (const row of schedules) {
    if (!byUser.has(row.UserID)) byUser.set(row.UserID, [])
    byUser.get(row.UserID).push(row)
  }
  return users.map(user => {
    const entries = byUser.get(user.ID)
    if (!entries) return user
    const active = activeSchedule(entries)
    if (!active) {
      const matches = entries.some(row => user.Status?.includes(`(${row.StartDate} to ${row.EndDate})`))
      return matches ? { ...user, Status: 'Available' } : user
    }
    const dateRange = `${active.StartDate} to ${active.EndDate}`
    const Status = active.Type === 'travel' ? buildTravelStatus({
      activity: active.TravelActivity, location: active.TravelLocation, dateRange,
      filePath: active.Attachments?.split('|')[0], lat: active.TravelLat, lng: active.TravelLng,
    }) : `On Leave — ${active.LeaveType}: ${active.LeaveReason} (${dateRange})`
    return { ...user, Status }
  })
}

export async function getPresenceSchedules(userId) {
  return getSharedPresenceSchedules(userId)
}

export async function savePresenceSchedule(userId, schedule) {
  const { error } = await staffRequest('save-schedule', { schedule })
  if (error) throw normalizePresenceScheduleError(error)
}

export async function cancelPresenceSchedule(userId, scheduleId = null) {
  const { error } = await staffRequest('cancel-schedule', { scheduleId })
  if (error) throw normalizePresenceScheduleError(error)
}

async function refreshGlobalDataForCurrentSession() {
  try {
    const session = useStore.getState().session
    if (!session?.ID) return
    const data = await getData(session.ID, session.Region || 'Region I')
    if (data && useStore.getState().session?.ID === session.ID) useStore.getState().setGlobalData(data)
  } catch (e) {
    console.warn('refreshGlobalDataForCurrentSession failed', e)
  }
}

// ── TASK HISTORY ────────────────────────────────────────────
export async function logHistory(taskId, action, actor, note = '') {
  const session = useStore.getState().session
  const actorId = session?.ID || null
  return supabase.from('TaskHistory').insert({
    TaskID: String(taskId), Action: action, Actor: actor, ActorID: actorId,
    Note: note, CreatedAt: new Date().toISOString(),
  })
}

export async function getTaskHistory(taskId) {
  const { data } = await supabase.from('TaskHistory')
    .select('*').eq('TaskID', taskId).order('CreatedAt', { ascending: true })
  return data || []
}

// ── TASKS ──────────────────────────────────────────────────
function makeTaskId() {
  const suffix = globalThis.crypto?.randomUUID?.()
    || Math.random().toString(36).slice(2, 12)
  return `T-${Date.now()}-${suffix}`
}

export async function createTasks({ retry = {}, ...draft }) {
  if (pilot) return legacyDispatch(await prepareTasks(draft), draft.actorName || 'Director')
  const tasks = await sendDraft(retry, 'dispatch', draft, () => prepareTasks(draft))
  return tasks.map(task => task.TaskID)
}

async function prepareTasks({ recipients = [], title, instructions, priority, category, deadline, files, priorityFlags = [], purposeCheckboxes = [], approvalAction = '' }) {
  if (useStore.getState().session?.Role === 'Administrator') throw Error('Administrators cannot dispatch tasks.')
  const uniqueRecipients = [...new Map(
    recipients
      .filter(recipient => recipient?.empId != null && String(recipient.empId).trim())
      .map(recipient => [String(recipient.empId), { ...recipient, empId: String(recipient.empId) }])
  ).values()]
  if (uniqueRecipients.length === 0) throw new Error('Select at least one unit personnel.')

  const fileUrl = files?.length ? await uploadFiles(files) : ''
  const session = useStore.getState().session
  const region = session?.Region || 'Region I'
  const createdAt = new Date().toISOString()
  const tasks = uniqueRecipients.map(recipient => ({
    TaskID: makeTaskId(), EmployeeID: recipient.empId, EmployeeName: recipient.empName,
    Title: title, Instructions: instructions,
    FileLink: fileUrl, Status: 'Assigned',
    Archived: 'FALSE', Deadline: taskDeadline(deadline),
    Priority: priority || 'Normal', Category: category || 'General',
    PriorityFlags: priorityFlags || [],
    PurposeCheckboxes: purposeCheckboxes || [],
    ApprovalAction: approvalAction || '',
    Region: region,
    CreatedAt: createdAt,
  }))

  return tasks
}

async function legacyDispatch(tasks, actorName) {
  const { error } = await supabase.from('Tasks').insert(tasks)
  if (error) throw error

  // The separate pilot still uses the older REST endpoints.
  for (let start = 0; start < tasks.length; start += 4) {
    const batch = tasks.slice(start, start + 4)
    const sideEffects = await Promise.allSettled(batch.map(async task => {
      const [, historyResult] = await Promise.all([
        createNotification(task.EmployeeID, `📋 New task assigned to you: "${task.Title}"`, 'task', task.TaskID),
        logHistory(task.TaskID, 'Dispatched', actorName),
      ])
      if (historyResult?.error) throw historyResult.error
    }))
    sideEffects.forEach((result, index) => {
      if (result.status === 'rejected') {
        console.error(`Task ${batch[index].TaskID} was created, but its notification/history could not be fully recorded:`, result.reason)
      }
    })
  }
  return tasks.map(task => task.TaskID)
}

export async function createTask({ empId, empName, ...taskDetails }) {
  const [taskId] = await createTasks({
    ...taskDetails,
    recipients: [{ empId, empName }],
  })
  return taskId
}

export async function editTask({ taskId, title, instructions, priority, category, deadline, files }) {
  const updates = { Title: title, Instructions: instructions, Priority: priority, Category: category, Deadline: taskDeadline(deadline) }
  if (files?.length) updates.FileLink = await uploadFiles(files)
  return staffAction('task-edit', { taskId, updates })
}

export async function setTaskStatus(taskId, status, actorName = '', actorId = null) {
  if (!pilot) {
    const token = credentials()
    return once(token, ['task-status',taskId,status], () => {
      if (!token || token !== credentials()) throw Error('Sign in again.')
      return submit('status', { taskId, status })
    })
  }
  const col = status === 'Received' ? 'ReceivedAt' : 'CompletedAt'
  const { error } = await supabase.from('Tasks').update({
    Status: status, [col]: new Date().toISOString(),
  }).eq('TaskID', taskId)
  if (error) throw error
  if (actorName) await logHistory(taskId, status, actorName)

  if (['Received', 'Completed'].includes(status)) {
    const { data: task } = await supabase.from('Tasks').select('*').eq('TaskID', taskId).single()
    if (task) {
      const msg = status === 'Received'
        ? `✅ ${task.EmployeeName} accepted "${task.Title}"`
        : `✅ ${task.EmployeeName} completed "${task.Title}"`

      // Find the user who dispatched (attached) this task
      const { data: historyEntries } = await supabase
        .from('TaskHistory')
        .select('*')
        .eq('TaskID', taskId)
        .eq('Action', 'Dispatched')
        .order('CreatedAt', { ascending: true })
        .limit(1)

      const dispatchEntry = historyEntries?.[0]
      let dispatcherId = null

      if (dispatchEntry) {
        if (dispatchEntry.ActorID) {
          dispatcherId = dispatchEntry.ActorID
        } else if (dispatchEntry.Actor) {
          // Look up user by Name as fallback
          const { data: usr } = await supabase
            .from('Users')
            .select('ID')
            .eq('Name', dispatchEntry.Actor)
            .limit(1)
          if (usr?.length) {
            dispatcherId = usr[0].ID
          }
        }
      }

      if (dispatcherId) {
        if (String(dispatcherId) !== String(actorId || '')) {
          await createNotification(dispatcherId, msg, 'task', taskId)
        }
      } else {
        // Safe fallback: notify Directors only
        const { data: directors } = await supabase.from('Users').select('ID').eq('Role', 'Director')
        if (directors?.length) {
          await Promise.all(directors
            .filter(d => String(d.ID) !== String(actorId || ''))
            .map(d => createNotification(d.ID, msg, 'task', taskId))
          )
        }
      }
    }
  }
}

export async function toggleArchive(taskId, archived) {
  return staffAction('task-archive', { ids: [taskId], archived })
}

// ── COMMENTS ───────────────────────────────────────────────
export async function addComment({ taskId, sender, message, files, retry = {} }) {
  if (!pilot) {
    await sendDraft(retry, 'chat', { taskId, message, files }, async () => {
      const paths = files?.length ? await uploadFiles(files) : ''
      return {
        taskId, message: paths ? JSON.stringify({ text: message || '', files: paths }) : message,
        preview: paths ? '📎 Sent an attachment' : (message || '').slice(0,50),
      }
    })
    return
  }
  let fileUrl = ''
  if (files?.length) fileUrl = await uploadFiles(files)
  const payload = fileUrl
    ? JSON.stringify({ text: message || '', files: fileUrl })
    : (message || '')

  const senderId = useStore.getState().session?.ID || null
  const { error } = await supabase.from('Comments').insert({
    TaskID: taskId, SenderName: sender, SenderID: senderId ? String(senderId) : null,
    Message: payload, TimeStamp: new Date().toISOString(), HiddenBy: '',
  })
  if (error) throw error

  const { data: task } = await supabase.from('Tasks').select('*').eq('TaskID', taskId).single()
  if (task) {
    const notifText = fileUrl ? '📎 Sent an attachment' : (message || '').substring(0, 50)
    const messageText = `💬 New message on "${task.Title}": ${notifText}`

    // Find the task sender (dispatcher) who attached the task
    const { data: historyEntries } = await supabase
      .from('TaskHistory')
      .select('*')
      .eq('TaskID', taskId)
      .eq('Action', 'Dispatched')
      .order('CreatedAt', { ascending: true })
      .limit(1)

    const dispatchEntry = historyEntries?.[0]
    let dispatcherId = null

    if (dispatchEntry) {
      if (dispatchEntry.ActorID) {
        dispatcherId = dispatchEntry.ActorID
      } else if (dispatchEntry.Actor) {
        // Fallback: look up user by Name
        const { data: usr } = await supabase
          .from('Users')
          .select('ID')
          .eq('Name', dispatchEntry.Actor)
          .limit(1)
        if (usr?.length) {
          dispatcherId = usr[0].ID
        }
      }
    }

    const session = useStore.getState().session
    const currentUserId = session?.ID

    const isEmployeeSender = String(task.EmployeeID) === String(currentUserId)

    if (isEmployeeSender) {
      // Receiver (Employee) sent a comment -> notify the task sender (dispatcher)
      if (dispatcherId && String(dispatcherId) !== String(currentUserId || '')) {
        await createNotification(dispatcherId, messageText, 'chat', taskId)
      }
    } else {
      // Task sender (dispatcher) sent a comment -> notify the task receiver (Employee)
      const notifyId = task.EmployeeID
      if (notifyId && String(notifyId) !== String(currentUserId || '')) {
        await createNotification(notifyId, messageText, 'chat', taskId)
      }
    }
  }
}

// ── NOTIFICATIONS ──────────────────────────────────────────
export async function createNotification(userId, message, type = 'info', taskId = '') {
  // TaskID has a foreign key to Tasks — '' is a real non-null value that
  // matches no row and fails the constraint, unlike NULL. Every non-task
  // notification (director-registration alert, approval notice) was silently
  // failing this insert until now; the caller only saw a swallowed error.
  const note = { UserID: String(userId), Message: message, Type: type, TaskID: taskId ? String(taskId) : null }
  const { data, error } = type === 'task' || type === 'chat'
    ? await staffRequest('notify', note)
    : await supabase.from('Notifications').insert(note).select('ID').single()
  if (error) { console.error('createNotification failed:', error.message); return }
  deliverPush(data?.ID)
}

// ── ANNOUNCEMENTS ──────────────────────────────────────────
export const ANNOUNCEMENT_SENDER_ROLES = ['Administrator', 'Director', 'Records', 'Unit Head']
export const canSendAnnouncements = (role) => ANNOUNCEMENT_SENDER_ROLES.includes(role)

/** Posts an announcement to the chosen recipients. Role is re-checked in the
 *  database before inserting the announcement and receipts. */
export async function createAnnouncement({ retry = {}, title, body, files, expiresAt, recipientIds }) {
  const prepare = async () => ({
    title, body, fileLink: files?.length ? await uploadFiles(files) : '', expiresAt: expiresAt || null, recipientIds,
  })
  if (pilot) return staffAction('announce', await prepare())
  await sendDraft(retry, 'announce', { title, body, files, expiresAt, recipientIds }, prepare)
}

/** Announcements addressed to this user that are still live.
 *  Expiry is applied here rather than by a scheduled job — an expired notice
 *  simply stops being selected, which needs no cron and cannot half-run. */
export async function getMyAnnouncements(userId) {
  if (!userId) return []
  const { data, error } = await supabase
    .from('AnnouncementRecipients')
    .select('ID, AnnouncementID, IsRead, Dismissed, Archived, Announcements(*)')
    .eq('UserID', String(userId))
  if (error) throw error
  const now = Date.now()
  return (data || [])
    .filter(r => r.Announcements)
    .filter(r => String(r.Announcements.Archived).toUpperCase() !== 'TRUE')
    .filter(r => !r.Announcements.ExpiresAt || new Date(r.Announcements.ExpiresAt).getTime() > now)
    .map(r => ({
      ...r.Announcements,
      recipientRowId: r.ID,
      isRead:    String(r.IsRead).toUpperCase() === 'TRUE',
      dismissed: String(r.Dismissed).toUpperCase() === 'TRUE',
      archived:  String(r.Archived).toUpperCase() === 'TRUE',
    }))
    .sort((a, b) => new Date(b.CreatedAt) - new Date(a.CreatedAt))
}

/** Announcements this user has sent. */
export async function getSentAnnouncements(senderId) {
  if (!senderId) return []
  const { data, error } = await supabase
    .from('Announcements')
    .select('*, AnnouncementRecipients(UserID, IsRead)')
    .eq('SenderID', String(senderId))
    .order('CreatedAt', { ascending: false })
  if (error) throw error
  return (data || []).map(a => ({
    ...a,
    archived: String(a.Archived).toUpperCase() === 'TRUE',
    recipientCount: a.AnnouncementRecipients?.length || 0,
    readCount: (a.AnnouncementRecipients || []).filter(r => String(r.IsRead).toUpperCase() === 'TRUE').length,
  }))
}

export async function setAnnouncementState(announcementId, userId, { isRead, dismissed, archived } = {}) {
  return staffAction('notice-state', { id: announcementId, isRead, dismissed, archived })
}

export async function archiveAnnouncement(announcementId, senderId, archived) {
  return staffAction('notice-archive', { id: announcementId, archived })
}

// ── PUSH SUBSCRIPTIONS ─────────────────────────────────────
// The database derives the owner from the validated staff session.
export async function savePushSubscription(subscription) {
  if (pilot || !credentials() || !subscription?.endpoint || !subscription.keys) return false
  const { error } = await supabase.rpc('taskflow_web_subscription', {
    p_token: credentials(), p_endpoint: subscription.endpoint, p_keys: subscription.keys,
  })
  return !error
}

export async function removePushSubscription(endpoint) {
  if (pilot || !endpoint || !credentials()) return
  const { error } = await supabase.rpc('taskflow_web_subscription', {
    p_token: credentials(), p_endpoint: endpoint, p_keys: null,
  })
  if (error) throw Error('Could not remove the browser subscription. Please retry.')
}

// This request is optional. The inbox and Android queue are already committed.
function deliverPush(notificationId) {
  const token = credentials()
  if (pilot || !import.meta.env.VITE_VAPID_PUBLIC_KEY || !token || notificationId == null || typeof fetch === 'undefined') return
  return fetch(site + '/api/push-send', {
    method: 'POST', redirect: 'error',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify({ notificationId }),
  }).catch(() => {})
}

// A web push may be older than the 20 most recent inbox entries.
export async function getInboxNotification(userId, id) {
  const { data, error } = await supabase.from('Notifications').select('ID,UserID,TaskID,Type,IsRead')
    .eq('UserID', userId).eq('ID', id).maybeSingle()
  if (error) throw error
  return data
}

export async function markNotificationsRead(userId) {
  await supabase.from('Notifications').update({ IsRead: 'TRUE' }).eq('UserID', userId)
}

export async function markNotificationRead(notifId) {
  await supabase.from('Notifications').update({ IsRead: 'TRUE' }).eq('ID', notifId)
}

export async function markChatNotificationsRead(taskId, userId) {
  if (!taskId || !userId) return
  await supabase.from('Notifications')
    .update({ IsRead: 'TRUE' })
    .eq('TaskID', String(taskId))
    .eq('Type', 'chat')
    .eq('UserID', String(userId))
    .eq('IsRead', 'FALSE')
}

export async function deleteNotification(notifId) {
  await supabase.from('Notifications').delete().eq('ID', notifId)
}

// ── PRESENCE ───────────────────────────────────────────────

export async function updateProfile(userId, changes) {
  await staffAction('edit', changes)
  if (!changes.password && changes.email === useStore.getState().session?.Email) {
    await refreshGlobalDataForCurrentSession()
  }
}

// Presence strings carry trailing machine-readable markers appended to the
// human text: `[TO:<path>]` for the travel-order file and `[GEO:<lat>,<lng>]`
// for a pinned location. Every display site must strip ALL of them — five
// separate call sites previously stripped only [TO:], so any new marker would
// have leaked into the UI as literal text.
const STATUS_MARKER_RE = /\s*\[(?:TO|GEO):[^\]]*\]/g

/** Builds an "Official Travel" presence string with its markers attached.
 *  Four call sites (profile toggle, calendar add/edit, profile edit modal, and
 *  the auto-apply scheduler) each assembled this by hand, and three of them
 *  omitted the [GEO:] marker — so a pinned location was silently dropped the
 *  moment the trip was edited or auto-applied. `dateRange` stays caller-supplied
 *  because the callers legitimately format it differently. */
export function buildTravelStatus({ activity, location, dateRange, filePath, lat, lng }) {
  const file = filePath ? ` [TO:${filePath}]` : ''
  const geo = (lat != null && lng != null && lat !== '' && lng !== '') ? ` [GEO:${lat},${lng}]` : ''
  return `Official Travel — ${activity} at ${location} (${dateRange})${file}${geo}`
}

export function stripStatusMarkers(status) {
  return String(status || '').replace(STATUS_MARKER_RE, '').trim()
}

/** Reads the pinned coordinates back out of a presence string, if present. */
export function parseStatusGeo(status) {
  const m = String(status || '').match(/\[GEO:(-?[\d.]+),(-?[\d.]+)\]/)
  if (!m) return null
  const lat = parseFloat(m[1])
  const lng = parseFloat(m[2])
  return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null
}

export async function updatePresence(userId, status) {
  const { error } = await staffRequest('status', { status })

  if (error) {
    // Do NOT update the local store here. This previously fell through and
    // wrote the new status into the session anyway "for optimistic UI", which
    // meant a failed write looked completely successful to the person making
    // it while the database — and therefore every other account — still held
    // the old status. Fail loudly instead so the caller can surface it.
    console.error('[PRESENCE] Update failed:', error.message)
    throw new Error(error.message || 'Could not update your availability. Please try again.')
  }

  const session = useStore.getState().session
  if (session && String(session.ID) === String(userId)) {
    useStore.getState().updateSession({ Status: status })
  }
}

// ── HELPERS ────────────────────────────────────────────────
export function parseMsg(raw) {
  try { const p = JSON.parse(raw); if (p.files !== undefined) return p } catch (e) {}
  return { text: raw, files: '' }
}

export function getStatusBadgeClass(status) {
  return { Assigned: 'badge-assigned', Received: 'badge-received', Completed: 'badge-completed' }[status] || 'badge-assigned'
}

export function getPriorityClass(priority) {
  return { Urgent: 'priority-urgent', High: 'priority-high', Medium: 'priority-medium', Low: 'priority-low', Normal: 'priority-normal' }[priority] || 'priority-normal'
}

/** Unsends one of your own messages for everyone in the thread. The row stays
 *  as a tombstone (Unsent=true, Message cleared) so both sides keep a
 *  "... unsent a message" placeholder rather than having text silently vanish.
 *  Ownership is re-checked server-side by the session RPC — the client
 *  only decides whether to *offer* the action. See unsend-comment-rpc.sql. */
export async function unsendComment(commentId, userId, senderName) {
  return staffAction('unsend', { commentId })
}

export function hasUserRead(hiddenBy, sessionName) {
  const name = String(sessionName || '').trim()
  if (!name) return false
  return String(hiddenBy || '').split(',').some((entry) => entry.trim() === name)
}

export function getUnreadCommentCount(comments, taskId, sessionName, sessionId) {
  return comments.filter(c =>
    String(c.TaskID) === String(taskId) &&
    (c.SenderID && sessionId ? String(c.SenderID) !== String(sessionId) : c.SenderName !== sessionName) &&
    !c.Unsent &&
    !hasUserRead(c.HiddenBy, sessionName)
  ).length
}

// ── DELETE TASK PERMANENTLY ────────────────────────────────
export async function deleteTask(taskId) {
  return deleteTasks([taskId])
}

export async function deleteTasks(taskIds) {
  return staffAction('task-delete', { ids: taskIds })
}

export async function restoreTasks(taskIds) {
  return staffAction('task-archive', { ids: taskIds, archived: false })
}

export async function deleteUser(userId, actorDirectorId, directorPassword = '') {
  return staffAction('account-delete', { userId, confirm: directorPassword })
}

export async function clearNotifications(userId) {
  await supabase.from('Notifications').delete().eq('UserID', userId)
}

export async function markChatRead(taskId, sessionName) {
  // Single atomic write via RPC (see mark-chat-read-rpc.sql) — avoids the
  // N-individual-UPDATE race that let a stale resync clobber the store.
  // Non-throwing: if the RPC hasn't been applied yet, chat still works,
  // it just won't clear the unread badge server-side until it is.
  const { error } = await supabase.rpc('mark_chat_read', { p_task_id: String(taskId), p_session_name: sessionName })
  if (error) console.error('markChatRead failed:', error.message)
}
// ── GOOGLE AUTH ────────────────────────────────────────────────
const googleRequests = () => android ? localStorage : sessionStorage

export async function signInWithGoogle(region) {
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: android ? callback : window.location.origin + '/',
      skipBrowserRedirect: true,
      queryParams: { prompt: 'select_account' },
    },
  })
  if (error) throw error
  const url = new URL(data.url)
  if (url.origin !== import.meta.env.VITE_SUPABASE_URL || url.protocol !== 'https:') throw Error('Invalid sign-in address.')
  const storage = googleRequests()
  storage.setItem(GOOGLE_REQUEST, JSON.stringify({ started: Date.now(), region }))
  try {
    if (android) await Browser.open({ url: url.href })
    else window.location.assign(url.href)
  } catch (err) {
    storage.removeItem(GOOGLE_REQUEST)
    throw err
  }
}

export function handleGoogleCallback(code) {
  const region = takeGoogleRequest(googleRequests())
  if (credentials() || !REGIONS.includes(region)) throw Error('Start a new sign-in.')
  return completeGoogle(supabase.auth, code, region, startSession)
}

export async function signOutGoogle() {
  await supabase.auth.signOut()
}

// ── Presence helpers ───────────────────────────────────────────
// Normalize full status string to base value
export function getPresenceBase(status) {
  if (!status || status === 'Available') return 'Available'
  if (status.startsWith('Official Travel')) return 'Official Travel'
  if (status.startsWith('On Leave')) return 'On Leave'
  return 'Available'
}

// Extract detail note from full status string
export function getPresenceDetail(status) {
  if (!status) return ''
  const dash = status.indexOf(' — ')
  return dash !== -1 ? status.slice(dash + 3) : ''
}
