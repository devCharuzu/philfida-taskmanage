import { useEffect, useState } from 'react'
import { credentials, expired, IDLE_KEY, ACCESS_KEY, flushRevocations, restoreAccess } from '../lib/access'
import { refreshAlerts } from '../lib/android'
import { staffAction } from '../lib/api'
import { supabase } from '../lib/supabase'
import { useStore } from '../store/useStore'
import { logout } from '../lib/logout'

const tooLate = () => expired(Number(localStorage.getItem(IDLE_KEY)))
let startup
async function bootstrap() {
  void flushRevocations(supabase).catch(() => {})
  if (!await restoreAccess()) return
  if (tooLate()) return logout(false)
  try {
    const profile = await staffAction('profile')
    useStore.getState().setSession(profile)
  } catch (error) {
    if (error.code === '28000') return logout(false)
    throw error
  }
}

export function useAccess() {
  const [hydrated, setHydrated] = useState(false)
  const [offline, setOffline] = useState(!navigator.onLine)
  const id = useStore(s => s.session?.ID)
  useEffect(() => {
    const reconnect = () => {
      if (!hydrated && credentials()) return window.location.reload()
      setOffline(false)
      void flushRevocations(supabase).catch(() => {})
      window.dispatchEvent(new Event('taskflow-resume'))
    }
    const disconnect = () => setOffline(true)
    startup ??= bootstrap()
    startup.then(() => setHydrated(true)).catch(disconnect)
    window.addEventListener('online', reconnect)
    window.addEventListener('offline', disconnect)
    return () => {
      window.removeEventListener('online', reconnect)
      window.removeEventListener('offline', disconnect)
    }
  }, [hydrated])

  useEffect(() => {
    if (!id) return
    let alive = true
    let lastRenewal = 0
    const check = () => {
      if (!tooLate()) return true
      void logout(false)
      return false
    }
    const invalid = error => {
      if (alive && error.code === '28000') void logout(false)
    }
    const activity = event => {
      if (!check()) { event.stopImmediatePropagation(); return }
      if (document.hidden || !event.isTrusted) return
      const now = Date.now()
      localStorage.setItem(IDLE_KEY, String(now))
      // Background polling must never renew an idle login.
      if (now - lastRenewal >= 15000) {
        lastRenewal = now
        staffAction('touch').catch(invalid)
      }
    }
    async function resume() {
      if (!check() || document.hidden || !navigator.onLine) return
      try {
        const profile = await staffAction('profile')
        if (!alive || !check()) return
        if (profile.ID !== id) return logout()
        setOffline(false)
        useStore.getState().updateSession(profile)
        window.dispatchEvent(new Event('taskflow-sync'))
        window.dispatchEvent(new Event('taskflow-route'))
        void refreshAlerts().catch(() => {})
      } catch (error) {
        invalid(error)
        if (alive) setOffline(true)
      }
    }
    const storage = event => {
      if (event.key === ACCESS_KEY || event.key === null) window.location.reload()
    }
    const events = ['pointerdown', 'keydown', 'touchstart', 'wheel']
    events.forEach(e => window.addEventListener(e, activity, true))
    document.addEventListener('visibilitychange', resume)
    window.addEventListener('taskflow-resume', resume)
    window.addEventListener('storage', storage)
    const interval = setInterval(check, 10000)
    const verify = setInterval(resume, 120000)
    void resume()
    return () => {
      alive = false
      clearInterval(interval)
      clearInterval(verify)
      events.forEach(e => window.removeEventListener(e, activity, true))
      document.removeEventListener('visibilitychange', resume)
      window.removeEventListener('taskflow-resume', resume)
      window.removeEventListener('storage', storage)
    }
  }, [id])
  return { hydrated, offline }
}
