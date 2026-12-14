import { useCallback, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

// Keep the role workspace mounted while Settings has its own address and
// history entry. Browser Back restores the profile, including after reload.
export function useWorkspaceTab(defaultTab) {
  const { pathname, state } = useLocation()
  const navigate = useNavigate()
  const base = pathname.replace(/\/settings\/?$/, '').replace(/\/$/, '')
  const settings = pathname.endsWith('/settings') || pathname.endsWith('/settings/')
  const [tab, select] = useState(settings ? 'profile' : defaultTab)

  const setTab = useCallback(next => {
    if (next === 'settings') {
      if (!settings) navigate(base + '/settings', { state:{ fromProfile:true } })
      return
    }
    if (settings) {
      if (!window.dispatchEvent(new Event('taskflow-leave-settings', { cancelable:true }))) return
      if (next === 'profile' && state?.fromProfile) navigate(-1)
      else navigate(base, { replace:true })
    }
    select(next)
  }, [base, navigate, settings, state])

  return [settings ? 'settings' : tab, setTab]
}
