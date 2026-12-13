import { android, Device, pilot } from './platform'
import { IDLE_KEY } from './access'

export const widgetAvailable = android && !pilot

export async function homeWidget(session, options = {}) {
  if (!widgetAvailable || !session?.ID) return
  return Device.widget({
    staff: String(session.ID),
    lastActive: Number(localStorage.getItem(IDLE_KEY)) || 0,
    ...options,
  })
}

// Only send a change signal. The native widget verifies ownership against
// the backend and never takes titles or credentials from a WebView message.
export function widgetSignature(id, tasks) {
  return JSON.stringify([id, tasks
    .filter(task => String(task.EmployeeID) === String(id) && task.Archived === 'FALSE'
      && ['Assigned', 'Received'].includes(task.Status))
    .map(task => [task.TaskID, task.Title, task.Status, task.Deadline])])
}
