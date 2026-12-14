import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useStore } from '../store/useStore'
import { Avatar } from './ProfilePhoto'
import Suggestions from './Suggestions'
import { feedback } from '../lib/api'
import NotificationBell from './NotificationBell'
import SettingsPage from './SettingsPage'
import WorkspaceTour from './WorkspaceTour'
import { UpcomingAvailabilityButton } from './UpcomingAvailabilityPanel'

const views = {
  'my-tasks': ['inbox', 'My tasks', 'Tasks'],
  monitor: ['kanban', 'Monitor', 'Monitor'],
  calendar: ['calendar-event', 'Calendar', 'Calendar'],
  archive: ['archive', 'Archive', 'Archive'],
  announcements: ['megaphone', 'Announcements', 'News'],
  suggestions: ['lightbulb', 'Suggestions', 'Suggest'],
  inbox: ['envelope', 'Suggestion inbox', 'Inbox'],
  users: ['people', 'Users', 'Users'],
  settings: ['gear', 'Settings', 'Settings'],
  profile: ['person', 'My profile', 'Profile'],
}

const navigation = {
  Employee: ['my-tasks', 'calendar', 'announcements', 'suggestions'],
  'Unit Head': ['my-tasks', 'monitor', 'calendar', 'announcements', 'suggestions'],
  Administrator: ['inbox', 'users', 'monitor', 'calendar', 'announcements', 'archive'],
  Director: ['monitor', 'calendar', 'announcements', 'archive', 'suggestions', 'users'],
  Records: ['monitor', 'calendar', 'announcements', 'archive', 'suggestions'],
}

export default function Workspace({ tab, setTab, setMonitorFilter, setDrawerOpen, badges = {}, children }) {
  const session = useStore(s => s.session)
  const touring = useStore(s => s.tourActive)
  const schedules = useStore(s => s.globalData.availabilitySchedules)
  const main = useRef(null)
  const previous = useRef(tab)
  const role = session?.Role
  const links = navigation[role] || navigation.Employee
  const [openReports, setOpenReports] = useState(0)
  const pendingTask = useStore(s => s.pendingTask)
  useLayoutEffect(() => {
    if (!pendingTask) return
    if (pendingTask.source) setMonitorFilter(pendingTask.source)
    setTab(pendingTask.tab)
  }, [pendingTask, setMonitorFilter, setTab])

  useEffect(() => {
    if (role !== 'Administrator') return
    let active = true
    async function refresh() {
      if (document.hidden) return
      try {
        const value = await feedback('count')
        if (active && Number.isInteger(value)) setOpenReports(value)
      } catch { /* Opening the inbox offers a manual retry. */ }
    }
    refresh()
    const timer = setInterval(refresh, 60000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      active = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [role, session?.ID])


  useEffect(() => {
    if (previous.current === tab) return
    previous.current = tab
    if (!touring) main.current?.focus({ preventScroll: true })
    main.current?.scrollTo({ top: 0, behavior: 'instant' })
  }, [tab, touring])

  function link(id, mobile = false) {
    const [icon, label, short] = views[id]
    const current = tab === id
    const count = id === 'inbox' ? openReports : badges[id]
    return (
      <button key={id} data-view={id} onClick={() => setTab(id)} aria-current={current ? 'page' : undefined} title={label}>
        <i className={'bi bi-' + icon + (current ? '-fill' : '')} aria-hidden="true" />
        <span>{mobile ? short : label}</span>
        {count > 0 && <b>{count > 99 ? '99+' : count}</b>}
      </button>
    )
  }

  return (
    <div className="desk">
      <a className="skip-to-main" href="#workspace">Skip to content</a>
      <header className="desk-bar">
        <div className="desk-logo">
          <img className="desk-seal" src="/philfida-seal.webp" width="42" height="42" alt="PhilFIDA" />
          <div><strong>Task<span>Flow</span></strong><small>PhilFIDA · {session?.Region}</small></div>
        </div>
        <nav aria-label="Workspace" className="desk-links">{links.map(id => link(id))}</nav>
        <div className="desk-tools">
          <UpcomingAvailabilityButton schedules={schedules} />
          <NotificationBell />
          <button className="desk-account" data-view="profile" title="My profile" onClick={() => setTab('profile')}
            aria-current={tab === 'profile' ? 'page' : undefined}>
            <Avatar photo={session.ProfilePic} name={session.Name} />
            <span className="sr-only">My profile </span>
            <span className="desk-person">{session?.Name}<small>{role === 'Employee' ? 'Unit Personnel' : role}</small></span>
          </button>
        </div>
      </header>
      <main id="workspace" ref={main} tabIndex={-1} className="desk-main" aria-label={views[tab]?.[1]}>
        {tab === 'settings' ? <SettingsPage key={'settings-'+session.ID} session={session} onBack={() => setTab('profile')} /> :
          tab === 'suggestions' || tab === 'inbox'
          ? <Suggestions key={session.ID} session={session} onCount={setOpenReports} />
          : children}
        {touring && <WorkspaceTour key={'tour-'+session.ID} session={session} tab={tab} setTab={setTab} setDrawerOpen={setDrawerOpen} />}
      </main>
      <nav className="desk-bottom" aria-label="Workspace">{links.map(id => link(id, true))}</nav>
    </div>
  )
}
