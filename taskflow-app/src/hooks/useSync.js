import { homeWidget, widgetAvailable, widgetSignature } from '../lib/widget'
import { logout } from '../lib/logout'
import { android } from '../lib/platform'
import { useEffect, useRef, useCallback } from 'react'
import { useStore } from '../store/useStore'
import { getData, getPresenceSchedules } from '../lib/api'
import { unlockAudio, playNotifSound } from '../lib/notifSound'
import { showLocalNotification, permissionState } from '../lib/notifications'

export function useSync() {
  // H5 FIX: depend only on the ID primitive — not the whole session object —
  // so presence-status changes don't trigger a full re-sync.
  const sessionId = useStore(s => s.session?.ID)
  const notifications = useStore(s => s.globalData.notifications)
  const lastWidget = useRef(null)
  const seenUnreadIdsRef = useRef(null)

  // H1 FIX: Read store values inside the async body via getState() rather than
  // capturing them in the useCallback closure — eliminates the unstable
  // setGlobalData reference that was causing re-render loops.
  const sync = useCallback(async () => {
    const session = useStore.getState().session
    if (!session) return
    try {
      const data = await getData(session.ID, session.Region || 'Central Office')
      const store = useStore.getState()
      if (data && store.session?.ID === session.ID) {
        store.setGlobalData({ ...data, lastSync: Date.now() })
        if (widgetAvailable) {
          const signature = widgetSignature(session.ID, data.tasks)
          const sync = signature !== lastWidget.current
          lastWidget.current = signature
          void homeWidget(session, { sync }).catch(() => { lastWidget.current = null })
        }
        const me = data.users.find(user => user.ID === session.ID)
        if (me && ['Name','Email','Unit','Office','Status','Designation','ProfilePic'].some(key => me[key] !== store.session[key])) {
          store.updateSession(me)
        }
      }
      return data
    } catch (e) {
      if (e.code === '28000' && useStore.getState().session?.ID === session.ID) return logout(false)
      console.error('Sync failed', e)
    }
  }, []) // intentionally no deps — always reads fresh from store

  // Schedule details are only readable through a credential-checked RPC, so
  // they do not use Postgres Changes (which requires direct table SELECT).
  // Poll this small roster separately so another account sees new filings
  // promptly without refreshing tasks, chat, and history every few seconds.
  const syncAvailability = useCallback(async () => {
    if (!sessionId) return
    try {
      const availabilitySchedules = await getPresenceSchedules(sessionId)
      if (useStore.getState().session?.ID !== sessionId) return
      const current = useStore.getState().globalData
      if (JSON.stringify(current.availabilitySchedules || []) !== JSON.stringify(availabilitySchedules)) {
        useStore.getState().setGlobalData({ ...current, availabilitySchedules })
      }
    } catch (error) {
      console.warn('Availability sync failed', error)
    }
  }, [sessionId])

  useEffect(() => {
    // Both the personal calendar and presence form emit this after a saved filing.
    window.addEventListener('presence-reminders-changed', syncAvailability)
    return () => window.removeEventListener('presence-reminders-changed', syncAvailability)
  }, [syncAvailability])

  // Single owner of "new unread notification -> sound + OS push + bell ring".
  // This hook mounts exactly once per page. NotificationBell renders twice
  // per page (desktop sidebar + mobile header, both always mounted) — letting
  // each instance independently detect "new" and play a sound doubled every
  // chime. Detecting it here instead means it only ever fires once.
  useEffect(() => {
    const unread = notifications.filter(n => n.IsRead === 'FALSE')
    const unreadIds = new Set(unread.map(n => String(n.ID)))

    if (seenUnreadIdsRef.current === null) {
      // First load — just baseline, no sound.
      seenUnreadIdsRef.current = unreadIds
      return
    }

    // The inbox is newest first, including batches received after a reconnect.
    const newest = unread.find(n => !seenUnreadIdsRef.current.has(String(n.ID)))

    if (newest && (!android || !document.hidden)) {
      unlockAudio()
      playNotifSound()
      useStore.getState().bumpNotifyPulse()
      // Show whenever the tab is not the user's current focus — `hidden` alone
      // misses the common case of the browser being open behind another app.
      const unfocused = typeof document === 'undefined' || document.hidden || !document.hasFocus()
      if (unfocused && permissionState() === 'granted') {
        const body = newest.Type === 'chat' ? 'You have a new message.' :
          newest.Type === 'task' ? 'You have a task update.' : 'You have a new notification.'
        showLocalNotification('PHILFIDA TaskFlow', body, `/?notification=${newest.ID}`)
      }
    }

    seenUnreadIdsRef.current = unreadIds
  }, [notifications])

  useEffect(() => {
    if (!sessionId) return

    window.addEventListener('taskflow-sync', sync)
    sync()

    // The staff session header is available to HTTP requests only. Refresh
    // both clients on the same cadence, including the regional schedule.
    // Spread synchronized office logins out and skip ticks during slow reads.
    let polling = false
    const poll = async () => {
      if (polling || !navigator.onLine) return
      polling = true
      try { await sync() } finally { polling = false }
    }
    const fallback = setInterval(poll, 14000 + Math.floor(Math.random() * 2001))
    return () => {
      window.removeEventListener('taskflow-sync', sync)
      clearInterval(fallback)
    }
  }, [sessionId, sync, syncAvailability])

  return { sync }
}
