import PersonalDetails from './PersonalDetails'
import DeveloperTools from './DeveloperTools'
import { widgetAvailable } from '../lib/widget'
import { AndroidAlerts, HomeWidget, Release } from './AndroidSettings'
import { android } from '../lib/platform'
import { useState, useEffect } from 'react'
import { isSoundEnabled, setSoundEnabled, playNotifSound } from '../lib/notifSound'
import {
  permissionState, requestPermission, subscribeToPush, unsubscribeFromPush,
  getSubscription, notificationsSupported, showLocalNotification, desktopDisabled, disableDesktop,
} from '../lib/notifications'
import { savePushSubscription, removePushSubscription } from '../lib/api'
import { useStore } from '../store/useStore'
import { tourPreference, saveTourPreference } from '../lib/tour'

export default function SettingsPage({ onBack, session, preview = false, previewRepeat = false, initialSection = 'personal' }) {
  const [section, setSection] = useState(initialSection)
  const [draft, setDraft] = useState(false)
  const [saving, setSaving] = useState(false)
  const sections = [
    ['personal','person','Personal details','Details'],
    ['alerts','bell','Notifications','Alerts'],
    ['app','phone','Mobile app','App'],
    ['tour','compass','Workspace tour','Tour'],
    ...(session.Role === 'Administrator' && !preview ? [['tools','tools','Developer tools','Tools']] : []),
  ]
  useEffect(() => {
    if (preview) return
    const guard = event => {
      if (saving || (draft && !window.confirm('Discard your unsaved personal details?'))) event.preventDefault()
    }
    const unload = event => { if (draft || saving) { event.preventDefault(); event.returnValue = true } }
    window.addEventListener('taskflow-leave-settings', guard)
    window.addEventListener('taskflow-settings-back', onBack)
    window.addEventListener('beforeunload', unload)
    return () => {
      window.removeEventListener('taskflow-leave-settings', guard)
      window.removeEventListener('taskflow-settings-back', onBack)
      window.removeEventListener('beforeunload', unload)
    }
  }, [draft, saving, preview, onBack])
  const startTour = useStore(s => s.setTourActive)
  const [repeat, setRepeat] = useState(() => tourPreference(session) === 'always')
  const [saveError, setSaveError] = useState(false)
  const [soundOn, setSoundOn] = useState(isSoundEnabled())
  const [desktopState, setDesktopState] = useState(permissionState())
  const [disabled, setDisabled] = useState(desktopDisabled)
  const [desktopBusy, setDesktopBusy] = useState(false)
  const [pushSubscribed, setPushSubscribed] = useState(false)
  const [desktopNote, setDesktopNote] = useState('')

  // Permission can be changed in the browser's own site settings while this is
  // open, so re-read it whenever the window regains focus rather than trusting
  // the value captured at mount.
  useEffect(() => {
    if (preview) return
    let alive = true
    const refresh = () => {
      if (!alive) return
      setDesktopState(permissionState())
      setDisabled(desktopDisabled())
    }
    refresh()
    getSubscription().then(async sub => {
      if (alive && sub && !desktopDisabled() && permissionState() === 'granted') {
        const saved = await savePushSubscription(sub.toJSON())
        if (alive && !desktopDisabled()) setPushSubscribed(saved)
      }
    }).catch(() => {})
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      alive = false
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [preview])

  // Desktop alerts need only permission. A push subscription is a separate,
  // optional upgrade that additionally covers "browser fully closed" — treating
  // it as a requirement meant the toggle refused to move whenever push was not
  // configured yet, with no explanation.
  const desktopOn = !disabled && desktopState === 'granted'

  // Permission must be requested from a user gesture — Safari refuses otherwise.
  async function toggleDesktop(next) {
    setDesktopBusy(true)
    setDesktopNote('')
    try {
      if (!next) {
        disableDesktop(true)
        setDisabled(true)
        const endpoint = await unsubscribeFromPush()
        if (endpoint) await removePushSubscription(endpoint)
        setPushSubscribed(false)
        setDesktopNote('Desktop alerts are off in this browser.')
        return
      }

      let state = permissionState()
      if (state === 'default') state = await requestPermission()
      setDesktopState(state)

      if (state === 'denied') {
        setDesktopNote('Your browser is blocking notifications for this site. Allow them in the address-bar site settings, then return here.')
        return
      }
      if (state !== 'granted') return

      // Alerts are live from here. Try to upgrade to push, but never let a
      // failure roll back what already works.
      disableDesktop(false)
      setDisabled(false)
      const sub = await subscribeToPush()
      const saved = !!sub && await savePushSubscription(sub)
      setPushSubscribed(saved)
      if (!saved) {
        setDesktopNote('Alerts are on while TaskFlow is open in a tab. Delivery with the browser closed still needs push setup on the server.')
      }
    } catch (e) {
      console.error('[PUSH] toggle failed:', e)
      setDesktopNote(e?.message || 'Could not enable desktop alerts.')
    } finally {
      setDesktopBusy(false)
    }
  }

  function toggleSound(val) {
    setSoundOn(val)
    setSoundEnabled(val)
    if (val) setTimeout(() => playNotifSound(), 100) // preview after state settles
  }

  return (
    <section className="settings-page" aria-label="Account settings" data-preview={preview || undefined}>
      <header className="settings-heading">
        <button type="button" disabled={saving} onClick={onBack} aria-label="Back to my profile">
          <i className="bi bi-arrow-left" aria-hidden="true" /> My profile
        </button>
        <i className="bi bi-chevron-right" aria-hidden="true" />
        <h1>Settings</h1>
      </header>
        <div className="settings-body">
          <nav aria-label="Settings sections">
            {sections.map(([id,icon,title,short]) => <button key={id} type="button" aria-label={title} data-short={short}
              aria-current={section===id ? 'page' : undefined} onClick={() => setSection(id)}>
              <i className={'bi bi-'+icon} aria-hidden="true" />{title}
            </button>)}
          </nav>
          <div className="settings-pane" hidden={section!=='personal'}>
            <PersonalDetails session={session} preview={preview} onDraft={setDraft} onSaving={setSaving} />
          </div>
          <div className="settings-pane" hidden={section!=='alerts'}>
            <h2>Notifications</h2>
          <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3.5">
            <div className="flex min-w-0 items-center gap-3">
              <div className={`w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0 transition-colors ${soundOn ? 'bg-green-100' : 'bg-slate-100'}`}>
                <i className={`bi text-base ${soundOn ? 'bi-volume-up-fill text-green-700' : 'bi-volume-mute-fill text-slate-400'}`} aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="mb-0 text-sm font-semibold text-slate-800 leading-tight">Notification sound</p>
                <p className="mb-0 mt-1 text-[11px] text-slate-500 leading-tight">{soundOn ? 'Chime plays on new alerts' : 'Muted — no chime on alerts'}</p>
              </div>
            </div>

            <button
              onClick={() => toggleSound(!soundOn)}
              className={`relative h-6 w-11 flex-shrink-0 rounded-full transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-600 focus-visible:ring-offset-2 ${soundOn ? 'bg-green-600' : 'bg-slate-300'}`}
              role="switch"
              aria-checked={soundOn}
              aria-label="Notification sound"
            >
              <span className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-200 ${soundOn ? 'translate-x-5' : 'translate-x-0'}`} />
            </button>
          </div>

          {android && <AndroidAlerts />}
          {notificationsSupported() && (
            <div className="mt-2 rounded-xl border border-slate-200 p-3.5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <div className={`w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0 transition-colors ${desktopOn ? 'bg-green-100' : 'bg-slate-100'}`}>
                    <i className={`bi text-base ${desktopOn ? 'bi-bell-fill text-green-700' : 'bi-bell-slash-fill text-slate-400'}`} aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="mb-0 text-sm font-semibold text-slate-800 leading-tight">Desktop alerts</p>
                    <p className="mb-0 mt-1 text-[11px] text-slate-500 leading-snug">
                      {desktopState === 'denied'
                        ? 'Blocked by your browser for this site.'
                        : desktopOn
                          ? (pushSubscribed
                              ? 'On while you’re signed in, even after closing this tab.'
                              : 'On while TaskFlow is open in a tab.')
                          : 'Get alerted while working in another tab or app.'}
                    </p>
                  </div>
                </div>
                {/* Deliberately still clickable when denied: pressing it explains
                    how to unblock, which a dead disabled switch never could. */}
                <button
                  onClick={() => toggleDesktop(!desktopOn)}
                  disabled={desktopBusy}
                  className={`relative h-6 w-11 flex-shrink-0 rounded-full transition-colors duration-200 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-600 focus-visible:ring-offset-2 ${desktopOn ? 'bg-green-600' : 'bg-slate-300'}`}
                  role="switch"
                  aria-checked={desktopOn}
                  aria-label="Desktop alerts"
                >
                  <span className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-200 ${desktopOn ? 'translate-x-5' : 'translate-x-0'}`} />
                </button>
              </div>

              {desktopNote && (
                <p className="mb-0 mt-2.5 border-t border-slate-100 pt-2.5 text-[11px] leading-snug text-slate-500">
                  {desktopNote}
                </p>
              )}

              {desktopOn && (
                <button
                  onClick={() => showLocalNotification('PHILFIDA TaskFlow', 'Desktop alerts are working.')}
                  className="mt-2 w-full rounded-lg py-1.5 text-[11px] font-semibold text-green-700 transition-colors hover:bg-green-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-600"
                >
                  Send a test alert
                </button>
              )}
            </div>
          )}

          {soundOn && (
            <button onClick={() => playNotifSound()}
              className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg py-2 text-[11px] font-semibold text-green-700 transition-colors hover:bg-green-50 hover:text-green-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-600">
              <i className="bi bi-play-circle-fill text-[11px]" aria-hidden="true" /> Preview sound
            </button>
          )}

          </div>
          <div className="settings-pane" hidden={section!=='app'}>
            <h2>Mobile app</h2>
          <div className="rounded-xl border border-slate-200 p-3.5">
            <div className="flex min-w-0 items-center gap-3">
              <div className="w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0 bg-green-100">
                <i className="bi bi-phone-fill text-base text-green-700" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="mb-0 text-sm font-semibold text-slate-800 leading-tight">TaskFlow on your phone</p>
                <p className="mb-0 mt-1 text-[11px] text-slate-500 leading-snug">
                  Same account, same data — tasks, availability and calendar on the go.
                </p>
              </div>
            </div>

            {!preview && section==='app' && <Release />}
          </div>
            {widgetAvailable && <HomeWidget session={session} preview={preview} />}
          </div>
          <div className="settings-pane" hidden={section!=='tour'}>
          <section data-tour="tour-settings" className="tour-settings">
            <div>
              <h2>Workspace tour</h2>
              <button type="button" onClick={() => {
                if (saving) return
                if (draft && !window.confirm('Starting the tour will discard unsaved profile changes. Continue?')) return
                setDraft(false)
                startTour(true)
              }}><i className="bi bi-play-fill" aria-hidden="true" />Start tour</button>
            </div>
            <label>Show at every sign-in
              <input type="checkbox" role="switch" checked={preview ? previewRepeat : repeat} onChange={event => {
                const saved = saveTourPreference(session, event.target.checked)
                setSaveError(!saved)
                if (saved) setRepeat(event.target.checked)
              }} />
            </label>
            {saveError && <p role="alert">Could not save preferences on this device.</p>}
          </section>

          </div>
          {session.Role === 'Administrator' && !preview && section==='tools' &&
            <div className="settings-pane"><DeveloperTools region={session.Region} /></div>}
        </div>
    </section>
  )
}
