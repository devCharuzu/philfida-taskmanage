// Resolve the destination from the signed-in user's inbox, never from a URL's
// task ID or message text. Match the visibility rules of taskflow_private.can_open.
export function inboxRoute(note, session, data) {
  if (!note?.TaskID || String(note.UserID) !== String(session.ID) || !['task', 'chat'].includes(note.Type)) return null
  const task = data.tasks.find(t => t.TaskID === note.TaskID)
  if (!task || task.Archived === 'TRUE' || task.Region !== session.Region) return null
  const owner = data.users.find(u => u.ID === task.EmployeeID && u.Region === task.Region)
  const unit = session.Unit || session.Office
  const manages = session.Role === 'Unit Head' && unit && [owner?.Unit, owner?.Office].includes(unit)
  if (session.ID !== task.EmployeeID && !['Director', 'Administrator', 'Records'].includes(session.Role) && !manages) return null
  return { taskId: task.TaskID, kind: note.Type, id: note.ID }
}

export const INBOX_ROUTE = 'taskflow_pending_notification'

// Persist only the notification ID in this tab until the staff session is ready.
export function requestNotification(id) {
  if (!/^\d+$/.test(id)) return
  sessionStorage.setItem(INBOX_ROUTE, String(id))
  window.dispatchEvent(new Event('taskflow-route'))
}

export function startBrowserAlerts() {
  // Capture cold launches before the router redirects to the dashboard.
  const url = new URL(window.location.href)
  if (url.searchParams.has('notification')) {
    requestNotification(url.searchParams.get('notification'))
    url.searchParams.delete('notification')
    window.history.replaceState(window.history.state, '', url)
  }
  navigator.serviceWorker?.addEventListener('message', ({ data }) => {
    if (data?.type === 'taskflow-open-notification') requestNotification(data.id)
  })
}
