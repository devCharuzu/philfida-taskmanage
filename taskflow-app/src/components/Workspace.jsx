import { useEffect, useRef } from 'react'
import { useStore } from '../store/useStore'
import { Avatar } from './ProfilePhoto'
import NotificationBell from './NotificationBell'
import WorkspaceTour from './WorkspaceTour'
import { UpcomingAvailabilityButton } from './UpcomingAvailabilityPanel'

const views = {
  'my-tasks': ['inbox', 'My tasks', 'Tasks'],
  monitor: ['kanban', 'Monitor', 'Monitor'],
  calendar: ['calendar-event', 'Calendar', 'Calendar'],
  archive: ['archive', 'Archive', 'Archive'],
  announcements: ['megaphone', 'Announcements', 'News'],
  users: ['people', 'Users', 'Users'],
  profile: ['person', 'My profile', 'Profile'],
}

const navigation = {
  Employee: ['my-tasks', 'calendar', 'announcements'],
  'Unit Head': ['my-tasks', 'monitor', 'calendar', 'announcements'],
  Administrator: ['users', 'monitor', 'calendar', 'announcements', 'archive'],
  Director: ['monitor', 'calendar', 'announcements', 'archive', 'users'],
  Records: ['monitor', 'calendar', 'announcements', 'archive'],
}

export default function Workspace({ tab, setTab, setDrawerOpen, badges = {}, children }) {
  const session = useStore(s => s.session)
  const touring = useStore(s => s.tourActive)
  const schedules = useStore(s => s.globalData.availabilitySchedules)
  const main = useRef(null)
  const previous = useRef(tab)
  const role = session?.Role
  const links = navigation[role] || navigation.Employee


  useEffect(() => {
    if (previous.current === tab) return
    previous.current = tab
    if (!touring) main.current?.focus({ preventScroll: true })
    main.current?.scrollTo({ top: 0, behavior: 'instant' })
  }, [tab, touring])

  function link(id, mobile = false) {
    const [icon, label, short] = views[id]
    const current = tab === id
    return (
      <button key={id} data-view={id} onClick={() => setTab(id)} aria-current={current ? 'page' : undefined} title={label}>
        <i className={'bi bi-' + icon + (current ? '-fill' : '')} aria-hidden="true" />
        <span>{mobile ? short : label}</span>
        {badges[id] > 0 && <b>{badges[id] > 99 ? '99+' : badges[id]}</b>}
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
        {children}
      </main>
      <nav className="desk-bottom" aria-label="Workspace">{links.map(id => link(id, true))}</nav>
      {touring && <WorkspaceTour key={session.ID} session={session} tab={tab} setTab={setTab} setDrawerOpen={setDrawerOpen} />}
    </div>
  )
}
