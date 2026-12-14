import { widgetAvailable } from '../lib/widget'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useStore } from '../store/useStore'
import { tourSteps, tourPreference, saveTourPreference } from '../lib/tour'
import { android, pushConfigured } from '../lib/platform'
import { notificationsSupported } from '../lib/notifications'
import SettingsPage from './SettingsPage'
import '../styles/tour.css'

const visible = selector => [...document.querySelectorAll(selector)].find(el => el.getClientRects().length)
const clamp = (v, low, high) => Math.max(low, Math.min(high, v))

// Measure in the same coordinate system as the fixed dialog. The active
// navigation moves from the header to the bottom bar at the mobile breakpoint.
function position(el, frame, card) {
  const rect = el.getBoundingClientRect()
  const view = window.visualViewport
  const x = view?.offsetLeft || 0, y = view?.offsetTop || 0
  const right = x + (view?.width || innerWidth), bottom = y + (view?.height || innerHeight)
  const left = Math.max(x+3, rect.left-5), top = Math.max(y+3, rect.top-5)
  const end = Math.min(right-3, rect.right+5), base = Math.min(bottom-3, rect.bottom+5)
  if (end <= left || base <= top) return false
  Object.assign(frame.style, {
    left:left+'px', top:top+'px', width:(end-left)+'px', height:(base-top)+'px',
  })
  card.style.width = Math.min(362, right-x-24) + 'px'
  const width = card.offsetWidth
  const center = (left+end)/2
  const above = top-y, below = bottom-base
  const side = Math.max(above, below) < 254 && Math.max(left-x, right-end) > width+36
  let cx, cy, arrow
  if (side) {
    arrow = left-x > right-end ? 'right' : 'left'
    cx = arrow === 'right' ? left-width-18 : end+18
    card.style.maxHeight = (bottom-y-24)+'px'
    cy = clamp((top+base-card.offsetHeight)/2, y+12, bottom-12-card.offsetHeight)
    card.style.setProperty('--pointer', clamp((top+base)/2-cy,16,card.offsetHeight-16)+'px')
  } else {
    arrow = below >= above ? 'top' : 'bottom'
    card.style.maxHeight = Math.max(90,Math.max(above,below)-30)+'px'
    cx = clamp(center-width/2, x+12, right-width-12)
    cy = arrow === 'top' ? base+18 : top-18-card.offsetHeight
    card.style.setProperty('--pointer', clamp(center-cx,16,width-16)+'px')
  }
  card.dataset.arrow = arrow
  card.style.left = cx+'px'
  card.style.top = cy+'px'
  return true
}

export default function WorkspaceTour({ session, tab, setTab, setDrawerOpen }) {
  const endTour = useStore(s => s.setTourActive)
  const original = useRef(tab === 'settings' ? 'profile' : tab)
  const dialog = useRef(null)
  const frame = useRef(null)
  const card = useRef(null)
  const direction = useRef(1)
  const [index, setIndex] = useState(0)
  const [steps, setSteps] = useState(() => tourSteps(session.Role))
  const [repeat, setRepeat] = useState(() => tourPreference(session) === 'always')
  const [saveError, setSaveError] = useState(false)
  const step = steps[index]
  const last = index === steps.length-1

  const finish = useCallback(() => {
    saveTourPreference(session, repeat)
    setDrawerOpen?.(false)
    setTab(original.current)
    endTour(false)
  }, [session, repeat, setDrawerOpen, setTab, endTour])

  function move(by) {
    if (by > 0 && last) return finish()
    if (index === 0 && by > 0) {
      setSteps(tourSteps(session.Role, {
        tasks: !!visible('.work-title'), status: !!visible('.task-step'),
        availability: !!visible('.availability button'),
        phone: android && pushConfigured, widget: widgetAvailable, desktop: !android && notificationsSupported(),
      }))
    }
    direction.current = by
    setIndex(i => Math.max(0,i+by))
  }

  useLayoutEffect(() => {
    const node = dialog.current
    node.showModal()
    return () => node.close()
  }, [])

  useEffect(() => {
    // A notification opened from the OS takes priority over the walkthrough.
    const interrupt = () => {
      if (sessionStorage.getItem('taskflow_pending_notification') || localStorage.getItem('taskflow_pending_alert')) finish()
    }
    window.addEventListener('taskflow-route',interrupt)
    window.addEventListener('taskflow-resume',interrupt)
    return () => {
      window.removeEventListener('taskflow-route',interrupt)
      window.removeEventListener('taskflow-resume',interrupt)
    }
  }, [finish])

  useLayoutEffect(() => {
    const root = dialog.current
    root.removeAttribute('data-ready')
    setDrawerOpen?.(step.panel === 'dispatch')
    if (tab !== step.tab) { setTab(step.tab); return }
    const panel = card.current
    panel.querySelector('.tour-copy').scrollTop = 0
    const target = frame.current
    let node, animation, missingSince
    const observer = new ResizeObserver(schedule)
    function schedule() {
      cancelAnimationFrame(animation)
      animation = requestAnimationFrame(measure)
    }
    function measure() {
      const match = visible(step.selector)
      if (!match) {
        root.removeAttribute('data-ready')
        missingSince ??= performance.now()
        if (performance.now()-missingSince < 650) return schedule()
        // A task may have been completed on another phone during this tour.
        const next = index+direction.current
        if (next < 0 || next >= steps.length) finish()
        else setIndex(next)
        return
      }
      missingSince = null
      if (node !== match) {
        if (node) observer.unobserve(node)
        node = match
        observer.observe(node)
      }
      node.scrollIntoView({block:innerHeight < 480 ? 'start' : 'center',inline:'nearest',behavior:'instant'})
      if (!position(node,target,panel)) {
        root.removeAttribute('data-ready')
        return schedule()
      }
      if (!root.hasAttribute('data-ready')) {
        root.setAttribute('data-ready','')
        panel.focus({preventScroll:true})
      }
    }
    observer.observe(panel)
    observer.observe(document.querySelector('#workspace'))
    const viewport = window.visualViewport
    window.addEventListener('resize',schedule)
    document.addEventListener('scroll',schedule,true)
    viewport?.addEventListener('resize',schedule)
    viewport?.addEventListener('scroll',schedule)
    schedule()
    return () => {
      cancelAnimationFrame(animation)
      observer.disconnect()
      window.removeEventListener('resize',schedule)
      document.removeEventListener('scroll',schedule,true)
      viewport?.removeEventListener('resize',schedule)
      viewport?.removeEventListener('scroll',schedule)
    }
  }, [step, index, tab, setTab, setDrawerOpen, steps.length, finish])

  const previewSection = step.selector?.includes('save-profile') ? 'personal' : step.selector?.includes('widget') ? 'app'
    : step.selector?.includes('tour-settings') ? 'tour' : 'alerts'
  return <>
    {step.panel === 'settings' && <SettingsPage key={previewSection} initialSection={previewSection} session={session} preview previewRepeat={repeat} onBack={finish} />}
    {createPortal(
      <dialog className="tour" ref={dialog} aria-labelledby="tour-title" aria-describedby="tour-body"
        data-target={step.selector} onCancel={e => { e.preventDefault(); finish() }}
        onKeyDown={e => {
          if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish() }
          if (e.key === 'ArrowRight' && !e.repeat) move(1)
          if (e.key === 'ArrowLeft' && index && !e.repeat) move(-1)
        }}>
        <div ref={frame} className="tour-focus" aria-hidden="true" />
        <section ref={card} className="tour-card" tabIndex={-1}>
          <div className="tour-head">
            <span>Workspace tour · {index === 0 ? (session.Role === 'Employee' ? 'Unit Personnel' : session.Role) : (index+1) + ' of ' + steps.length}</span>
            <button onClick={finish} aria-label="Close tour"><i className="bi bi-x-lg" /></button>
          </div>
          <div className="tour-copy" aria-live="polite" aria-atomic="true">
            <h2 id="tour-title">{step.title}</h2>
            <p id="tour-body">{step.body}</p>
            {last && <label><input type="checkbox" checked={repeat} onChange={e => {
              setRepeat(e.target.checked)
              setSaveError(!saveTourPreference(session, e.target.checked))
            }} /> Show at every sign-in</label>}
            {saveError && <p role="alert">Could not save on this device.</p>}
          </div>
          <div className="tour-actions">
            {!last && <button onClick={finish}>Skip tour</button>}
            {index > 0 && <button onClick={() => move(-1)}>Back</button>}
            <button className="btn-primary" onClick={() => move(1)}>{last ? 'Finish' : 'Next'}
              <i className={last ? 'bi bi-check-lg' : 'bi bi-arrow-right'} aria-hidden="true" />
            </button>
          </div>
        </section>
      </dialog>, document.body)}
  </>
}
