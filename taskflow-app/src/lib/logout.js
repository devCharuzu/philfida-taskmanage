import { INBOX_ROUTE } from './alertRoute'
import { useStore } from '../store/useStore'
import { supabase, googleStorageKey } from './supabase'
import { forgetAccess, flushRevocations } from './access'
import { clearAndroid } from './android'
import { android, protectedStorage } from './platform'
import { unsubscribeFromPush } from './notifications'

let closing
export function logout(explicit = true) {
  if (closing) return closing
  // Hide the old workspace immediately. The final navigation will mount
  // the sign-in form once device and session cleanup have finished.
  useStore.getState().clearSession(true)
  sessionStorage.removeItem('philfida_open_announcement')
  sessionStorage.removeItem('taskflow_download')
  if (explicit) sessionStorage.removeItem(INBOX_ROUTE)
  const cleanup = [
    forgetAccess().then(() => flushRevocations(supabase)),
    clearAndroid(explicit),
    supabase.auth.signOut({ scope: 'local' }),
  ]
  // Revoking the staff session also removes its browser subscription on the server.
  if (explicit && !android) cleanup.push(unsubscribeFromPush())
  closing = Promise.race([Promise.allSettled(cleanup), new Promise(resolve => setTimeout(resolve, 2500))])
    .then(async () => {
      // Supabase signOut may fail offline. A stale Google refresh token must
      // not remain available to a second user on this phone.
      await Promise.allSettled(['', '-code-verifier', '-user'].map(suffix =>
        protectedStorage.removeItem(googleStorageKey + suffix)))
      window.location.replace('/')
    })
  return closing
}
