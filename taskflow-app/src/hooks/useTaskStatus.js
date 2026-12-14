import { useRef, useState } from 'react'
import { setTaskStatus } from '../lib/api'

export function useTaskStatus(session, sync) {
  const pending = useRef(new Set())
  const [loadingTask, setLoading] = useState(new Set())

  async function handleStatusUpdate(taskId, status) {
    if (pending.current.has(taskId)) return
    pending.current.add(taskId)
    setLoading(new Set(pending.current))
    try {
      await setTaskStatus(taskId, status, session.Name, session.ID)
      await sync()
    } catch {
      await sync()
      window.alert('Could not confirm the task update. Check the current status before trying again.')
    } finally {
      pending.current.delete(taskId)
      setLoading(new Set(pending.current))
    }
  }
  return { loadingTask, handleStatusUpdate }
}
