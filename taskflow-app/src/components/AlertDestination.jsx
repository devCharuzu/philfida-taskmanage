import { useEffect, useState } from 'react'
import { useStore } from '../store/useStore'
import { inboxRoute, INBOX_ROUTE, taskDestination } from '../lib/alertRoute'
import { getData, getInboxNotification, markNotificationRead, staffAction } from '../lib/api'
import { ROUTE } from '../lib/android'
import { expired, IDLE_KEY } from '../lib/access'
import ChatModal from './ChatModal'

export default function AlertDestination({ session }) {
  const data = useStore(s => s.globalData)
  const [opened, setOpened] = useState(null)
  const [notice, setNotice] = useState('')
  const task = data.tasks.find(t => t.TaskID === opened?.taskId)
  const close = () => setOpened(null)
  const sync = () => window.dispatchEvent(new Event('taskflow-sync'))

  useEffect(() => {
    let sequence = 0
    let resolving
    async function open() {
      const event = localStorage.getItem(ROUTE)
      const id = sessionStorage.getItem(INBOX_ROUTE)
      const target = id || event
      if (!target || resolving === target) return
      const request = ++sequence
      resolving = target
      setNotice('Opening notification…')
      try {
        const [fresh, resolved] = await Promise.all([
          getData(session.ID, session.Region),
          id ? null : staffAction('resolve', { event }),
        ])
        let route = resolved
        if (id) {
          const note = fresh.notifications.find(n => String(n.ID) === id) || await getInboxNotification(session.ID, id)
          route = inboxRoute(note, session, fresh)
        }
        if (request !== sequence || expired(Number(localStorage.getItem(IDLE_KEY)))) return
        if (id) sessionStorage.removeItem(INBOX_ROUTE)
        else if (localStorage.getItem(ROUTE) === event) localStorage.removeItem(ROUTE)
        close()
        const assignment = route && fresh.tasks.find(t => t.TaskID === route.taskId)
        if (!assignment || String(assignment.Archived).toUpperCase() === 'TRUE') {
          setNotice('This item is no longer available. Check your notifications.')
          window.dispatchEvent(new Event('open-inbox'))
          return
        }
        setNotice('')
        useStore.getState().setGlobalData({
          ...fresh,
          notifications: fresh.notifications.map(n => n.ID === route.id ? { ...n, IsRead: 'TRUE' } : n),
        })
        if (route.kind === 'chat') setOpened(route)
        else {
          useStore.getState().setPendingTask(taskDestination(assignment, session, fresh))
          void markNotificationRead(route.id)
        }
      } catch (e) {
        if (request === sequence && e.code !== '28000') {
          setNotice('Could not open this notification. Check your connection and try again.')
          window.dispatchEvent(new Event('open-inbox'))
        }
      } finally {
        if (request === sequence) resolving = null
      }
    }
    window.addEventListener('taskflow-route', open)
    void open()
    return () => {
      sequence++
      window.removeEventListener('taskflow-route', open)
    }
  }, [session])

  useEffect(() => {
    if (!notice) return
    const timeout = setTimeout(() => setNotice(''), 5000)
    return () => clearTimeout(timeout)
  }, [notice])

  if (!task) return notice ? (
    <p role="status" className="pointer-events-none fixed bottom-16 left-1/2 z-[9999] w-max max-w-[90vw] -translate-x-1/2 rounded-lg bg-slate-900 px-4 py-3 text-sm text-white shadow-lg">
      {notice}
    </p>
  ) : null
  return <ChatModal key={task.TaskID} taskId={task.TaskID} taskTitle={task.Title} onClose={close} onSync={sync} />
}
