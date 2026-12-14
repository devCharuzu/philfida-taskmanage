import { homeWidget } from '../lib/widget'
import { QRCodeSVG } from 'qrcode.react'
import { createContext, useContext, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { App } from '@capacitor/app'
import { PushNotifications as Push } from '@capacitor/push-notifications'
import { android, Device, pilot, pushConfigured, site } from '../lib/platform'
import { alertChoices, enableAlerts, testAlert, clearAndroid } from '../lib/android'
import { staffAction } from '../lib/api'

async function releaseInfo(download = false) {
  if (pilot) return { release: null }
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 15000)
  try {
    const response = await fetch(site + '/api/android-release', {
      method: 'POST', redirect: 'error', signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ download }),
    })
    if (!response.ok) throw Error('Download unavailable')
    const info = await response.json()
    const r = info.release
    if (r !== null && (!Number.isSafeInteger(r?.version_code) || r.version_code < 1 ||
        !Number.isSafeInteger(r.bytes) || r.bytes < 1 || !/^[a-f0-9]{64}$/.test(r.sha256) ||
        typeof r.version_name !== 'string')) throw Error('Invalid release')
    return info
  } finally { clearTimeout(timeout) }
}

let checking
function checkRelease() {
  if (!checking) checking = Promise.all([releaseInfo(), android ? App.getInfo() : null])
    .finally(() => { checking = null })
  return checking
}

function DownloadCode() {
  return <figure className="apk-code">
    <QRCodeSVG role="img" title="QR code to download TaskFlow for Android"
      value={window.location.origin + '/android/download'} level="M" size={205} marginSize={4} />
    <figcaption>Scan to download</figcaption>
  </figure>
}

// A workspace prompt and Settings can be visible together. Share the transfer
// until the verified file has been handed to the browser's download UI.
let webTransfer
async function saveApk(release) {
  const info = await releaseInfo(true)
  const path = '/android/download?version=' + release.version_code
  if (info.url !== window.location.origin + path || info.release?.sha256 !== release.sha256 ||
      info.release.version_code !== release.version_code || info.release.bytes !== release.bytes) throw Error()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 180000)
  try {
    const response = await fetch(path, { redirect: 'error', signal: controller.signal })
    if (!response.ok) throw Error()
    const bytes = await response.arrayBuffer()
    if (bytes.byteLength !== release.bytes) throw Error()
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
    if (Array.from(hash, b => b.toString(16).padStart(2,'0')).join('') !== release.sha256) throw Error()
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([bytes], {type: 'application/vnd.android.package-archive'}))
    link.download = 'taskflow-' + release.version_code + '.apk'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 60000)
  } finally { clearTimeout(timer) }
}

function WebDownload({ release, compact = false }) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  async function download() {
    setFailed(false)
    setBusy(true)
    try {
      if (!webTransfer) webTransfer = saveApk(release).finally(() => { webTransfer = null })
      await webTransfer
    } catch { setFailed(true) }
    finally { setBusy(false) }
  }
  return <>
    <button className={compact ? 'font-semibold underline' : 'btn-primary w-full'} onClick={download} disabled={busy}>
      <i className="bi bi-android2" aria-hidden="true" />
      {busy ? 'Downloading…' : compact ? 'Download APK' : 'Download Android app'}
    </button>
    {failed && <p role="alert">Download unavailable. Refresh and try again.</p>}
  </>
}

function AndroidUpdate({ release }) {
  const { version_code, bytes: total, sha256 } = release
  const [installing, setInstalling] = useState(false)
  const [transfer, setTransfer] = useState({ state: 'checking' })
  const [attempt, setAttempt] = useState(0)
  const [hint, setHint] = useState('')
  useEffect(() => {
    let active = true, timer
    async function check(start) {
      try {
        const status = await Device.updateDownload({ version_code, bytes: total, sha256, start })
        if (!active) return
        setTransfer(status)
        if (status.state === 'running' || status.state === 'waiting') {
          timer = setTimeout(() => check(false), 1000)
        }
      } catch {
        if (active) setTransfer({ state: 'failed' })
      }
    }
    check(attempt > 0)
    return () => { active = false; clearTimeout(timer) }
  }, [attempt, version_code, total, sha256])

  async function install() {
    setInstalling(true)
    setHint('')
    try {
      const result = await Device.installUpdate({ version_code, bytes: total, sha256 })
      if (result?.permission) setHint('Allow installs from TaskFlow in Android settings, then return and tap Install update again.')
    } catch {
      setHint('Could not open the installer. Reopen Settings to check the download again.')
    } finally { setInstalling(false) }
  }

  const { state, bytes } = transfer
  if (state === 'complete') return <>
    <p role="status">Saved to Downloads. File verified. Confirm Update in the Android installer.</p>
    <button className="btn-primary w-full" onClick={install} disabled={installing}>
      {installing ? 'Verifying…' : 'Install update'}
    </button>
    <button className="underline" onClick={() => Device.openDownloads()
      .catch(() => setHint('Open the Files app and select Downloads.'))}>Open Downloads</button>
    {hint && <p role="alert">{hint}</p>}
  </>
  const pending = state === 'running' || state === 'waiting'
  const percent = Math.min(99, Math.floor(100 * (bytes || 0) / release.bytes))
  return <>
    {pending && <>
      <progress className="w-full" aria-label="TaskFlow download" max="100" value={percent} />
      <p role="status">{state === 'waiting' ? 'Paused. Android will retry automatically.' :
        'Downloading TaskFlow… ' + percent + '%'} You can check progress in Settings.</p>
    </>}
    {state === 'failed' && <p role="alert">The update could not be downloaded or verified. Check your connection and free space, then retry.</p>}
    {!pending && <button className="btn-primary w-full" disabled={state === 'checking'} onClick={() => {
      setTransfer({ state: 'checking' })
      setAttempt(n => n + 1)
    }}>
      <i className="bi bi-android2" aria-hidden="true" />
      {state === 'checking' ? 'Checking Downloads…' : state === 'failed' ? 'Retry download' : 'Update TaskFlow'}
    </button>}
  </>
}

// Android's notification actions work across cold starts, before the staff
// session or the bell has mounted. Only the OS Update action starts a transfer.
const ReleaseContext = createContext(null)

export function UpdateProvider({ children, enabled }) {
  const [notice, setNotice] = useState(null)
  useEffect(() => {
    if (!enabled || pilot) return
    let active = true, running = false, queuedTap = false, lastCheck = 0
    async function check(event) {
      if (running) {
        if (event?.type === 'taskflow-update') queuedTap = true
        return
      }
      running = true
      try {
        const [{ release }, app] = await checkRelease()
        if (!active) return
        const installed = android ? Number(app.build) : 0
        if (android && (!Number.isSafeInteger(installed) || installed <= 0)) return
        lastCheck = Date.now()
        const code = release?.version_code || 0
        const tap = android ? await Device.takeUpdateTap().catch(() => null) : null
        if (android) Device.updateNotice({ version_code: code }).catch(() => {})
        if (!active) return
        if (code <= installed) { setNotice(null); return }
        let failed = false
        if (tap?.code === code) {
          try {
            await Device.updateDownload({ version_code:code,bytes:release.bytes,sha256:release.sha256,start:true })
          } catch { failed = true }
        }
        if (active) setNotice(current => {
          if (current?.release.version_code === code && !tap?.code) return current
          return { release, tap: tap?.code ? Date.now() : 0, failed }
        })
      } catch { /* Public checks must never block sign-in or staff work. */ }
      finally {
        running = false
        if (active && queuedTap) { queuedTap = false; check() }
      }
    }
    const visible = () => { if (!document.hidden && Date.now() - lastCheck > 60000) check() }
    check()
    const timer = setInterval(visible, 30 * 60 * 1000)
    window.addEventListener('taskflow-update', check)
    window.addEventListener('taskflow-resume', check)
    window.addEventListener('online', check)
    document.addEventListener('visibilitychange', visible)
    return () => {
      active = false
      clearInterval(timer)
      window.removeEventListener('taskflow-update', check)
      window.removeEventListener('taskflow-resume', check)
      window.removeEventListener('online', check)
      document.removeEventListener('visibilitychange', visible)
    }
  }, [enabled])
  return <ReleaseContext.Provider value={notice}>{children}</ReleaseContext.Provider>
}

export function useReleaseAlert(staff) {
  const notice = useContext(ReleaseContext)
  const [receipt, setReceipt] = useState(null)
  const code = notice?.release.version_code
  const key = 'taskflow-release-' + staff
  function mark(state = 'read') {
    const next = { code, state, tap: notice?.tap }
    setReceipt(next)
    try { localStorage.setItem(key, JSON.stringify(next)) } catch { /* memory only */ }
  }
  if (!notice) return null
  let saved = receipt
  if (!saved) {
    try { saved = JSON.parse(localStorage.getItem(key)) } catch { /* storage disabled */ }
  }
  const state = saved?.code === code ? saved.state : null
  const tap = notice.tap && notice.tap !== saved?.tap ? notice.tap : 0
  if (state === 'cleared' && !tap) return null
  return {
    ID: 'android-' + code, Message: 'TaskFlow for Android ' + notice.release.version_name + ' is available',
    IsRead: state || tap ? 'TRUE' : 'FALSE', Type:'update', ...notice, tap, mark,
  }
}

export function ReleaseAlert({ alert, onRead }) {
  return <div className="release-alert" onClick={onRead}>
    <div className="flex items-center gap-2">
      <i className="bi bi-android2 text-emerald-800 text-lg" aria-hidden="true" />
      <strong>App update</strong>
      {alert.IsRead === 'FALSE' && <span className="text-emerald-700">New</span>}
    </div>
    <p>{alert.Message} · {(alert.release.bytes/1048576).toFixed(1)} MB</p>
    {alert.failed && <p role="alert">Could not start automatically. Tap Update TaskFlow to retry.</p>}
    {android ? <AndroidUpdate release={alert.release} /> : <WebDownload release={alert.release} compact />}
  </div>
}

export function Release({ page = false }) {
  const [release, setRelease] = useState()
  const [build, setBuild] = useState(0)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    checkRelease()
      .then(([info, app]) => {
        if (!active) return
        setBuild(Number(app?.build || 0))
        setRelease(info.release)
      })
      .catch(() => { if (active) setError('Could not check Android releases.') })
    return () => { active = false }
  }, [])
  const available = release && build < release.version_code
  return <div className={page ? 'apk-options' : 'mt-3 text-xs text-slate-600'}>
    <div className="min-w-0 space-y-2">
      {page && <header>
        <h1>TaskFlow for Android</h1>
        <p>Download the app without an account.</p>
      </header>}
      {error && <p role="alert" className="text-red-800">{error} <button className="underline" onClick={() => window.location.reload()}>Retry</button></p>}
      {!error && release === undefined && <p role="status">Checking Android releases…</p>}
      {release === null && <p>No Android release is available yet.</p>}
      {release && !available && <p>TaskFlow is up to date.</p>}
      {available && <>
        {android && build < release.minimum_code && <p className="font-semibold text-amber-800">This version is no longer supported. Please update TaskFlow.</p>}
        {android ? <AndroidUpdate release={release} /> : <WebDownload release={release} />}
        <p>Version {release.version_name} · {(release.bytes / 1048576).toFixed(1)} MB · APK</p>
        <details><summary className="cursor-pointer">Verify SHA-256</summary><code className="break-all">{release.sha256}</code></details>
        {!android && !page && <>
          <Link className="block underline" to="/android">Installation guide</Link>
          <details>
            <summary className="cursor-pointer">Open on another phone</summary>
            <DownloadCode />
          </details>
        </>}
      </>}
    </div>
    {page && available && !android && <DownloadCode />}
  </div>
}

export function DownloadPage() {
  return <main className="apk-page">
    <section>
      <div className="agency">
        <img src="/philfida-seal.webp" width="58" height="58" alt="PhilFIDA" />
        <div><span>Republic of the Philippines</span>Philippine Fiber Industry<br />Development Authority</div>
      </div>
      <div className="apk-card">
        <Release page />
        <footer>
          <h2>Getting started</h2>
          <p>Open the downloaded APK on your Android phone and tap <strong>Install</strong>.
            Then open TaskFlow and sign in or choose <strong>Create an account</strong>.
            New accounts need Director approval to access the workspace.</p>
        </footer>
      </div>
      <Link to="/"><i className="bi bi-arrow-left" aria-hidden="true" /> Back to TaskFlow</Link>
    </section>
  </main>
}

export function AndroidAlerts() {
  const [settings, setSettings] = useState(alertChoices)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const notify = e => setMessage(e.detail)
    window.addEventListener('alert-status', notify)
    return () => window.removeEventListener('alert-status', notify)
  }, [])
  async function run(action) {
    setBusy(true)
    try { setMessage(await action() || '') }
    catch { setMessage('Could not update alerts. Check your connection and try again.') }
    finally { setSettings(alertChoices()); setBusy(false) }
  }
  return <section className="mt-3 rounded-xl border border-slate-200 p-3.5 text-xs text-slate-600 space-y-3">
    <div data-tour="android-alerts" className="space-y-3">
      <h3 className="font-semibold text-sm text-slate-800">Android alerts</h3>
      {pushConfigured && <>
        <p>{pilot ? 'Staging sends task and chat alerts while you’re signed in. Your inbox works without notification permission.' : 'Get discreet alerts while signed in, even with your screen locked. Your inbox works without notification permission.'}</p>
        {['tasks','chats'].map(key => <label key={key} className="flex items-center justify-between font-semibold min-h-10">
          {key === 'tasks' ? 'Tasks' : 'Chat'}
          <input type="checkbox" className="w-5 h-5" disabled={busy} checked={!!settings[key]}
            onChange={e => run(() => enableAlerts({ ...settings, [key]: e.target.checked }, true))} />
        </label>)}
        {(settings.tasks || settings.chats) && <button disabled={busy} className="btn-primary w-full" onClick={() => run(async () => {
          await testAlert()
          return pilot ? 'Test queued in staging. Lock the screen to check delivery.' : 'Test queued. Lock the screen to check delivery.'
        })}>Send a test alert</button>}
      </>}
      {android && !pushConfigured && <p>Push is unavailable in this build. You can still use the inbox.</p>}
    </div>
    {android && !pilot && <>
      <p>TaskFlow checks for new versions in the background. Allow phone notifications to get an update alert even when signed out.</p>
      <button disabled={busy} className="font-semibold text-green-800" onClick={() => run(async () => {
        const { receive } = await Push.checkPermissions()
        if (receive === 'granted' || receive === 'denied') {
          await Device.notificationSettings()
          return 'Manage the App updates channel in Android notification settings.'
        }
        if ((await Push.requestPermissions()).receive !== 'granted') return 'You can still check for updates here.'
        window.dispatchEvent(new Event('taskflow-resume'))
        return 'Phone notifications are allowed for updates.'
      })}>App update alerts</button>
    </>}
    <button className="font-semibold text-green-800" disabled={busy} onClick={() => run(async () => {
      if (!window.confirm('Sign out other sessions and disable all Android alerts for this account?')) return
      await staffAction('revoke-all')
      await clearAndroid(true)
      return 'Other sessions and Android alerts have been revoked.'
    })}>Revoke alerts and sign out other devices</button>
    {message && <p role="status">{message}</p>}
  </section>
}

export function HomeWidget({ session, preview }) {
  const [widget, setWidget] = useState(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  useEffect(() => {
    if (preview) return
    let active = true
    const check = () => homeWidget(session).then(result => {
      if (active) {
        setWidget(result)
        if (result.installed) setMessage('')
      }
    }).catch(() => {
      if (active) setMessage('Reopen TaskFlow to check your widget settings.')
    })
    check()
    window.addEventListener('taskflow-resume', check)
    return () => {
      active = false
      window.removeEventListener('taskflow-resume', check)
    }
  }, [session.ID, preview])

  async function change(options) {
    if (preview || busy) return
    setBusy(true)
    setMessage('')
    try {
      const result = await homeWidget(session, options)
      setWidget(result)
      if (options.pin && result.requested) setMessage('Confirm placement on your home screen.')
    } catch {
      setMessage('Could not update your widget. Please try again.')
    } finally { setBusy(false) }
  }

  return <section className="mt-3 rounded-xl border border-slate-200 p-3.5 text-xs text-slate-600 space-y-3">
    <h3 className="font-semibold text-sm text-slate-800">Home screen widget</h3>
    <div aria-hidden="true" className="rounded-2xl px-3.5 py-3 text-white"
      style={{ background: 'linear-gradient(105deg, #042f2a, #09644f)' }}>
      <div className="flex items-center gap-1.5 font-bold text-sm">
        <img src="/taskflow.svg" width="24" height="24" alt="" />
        TaskFlow
        <span className="ml-auto rounded-full bg-amber-300 px-2 py-0.5 text-emerald-950 text-[11px]">My tasks</span>
        <i className="bi bi-arrow-clockwise ml-1" />
      </div>
      <div className="mt-2 font-semibold text-sm">Your next assignment</div>
      <div className="mt-1 text-amber-200">Open tasks and deadlines</div>
    </div>
    <p>Anyone who can see your home screen can read up to five open task titles and deadlines while you’re signed in. Tap the refresh arrow for updates.</p>
    <label data-tour="widget" className="flex min-h-10 items-center justify-between gap-2 font-semibold text-sm text-slate-800">
      Show my tasks
      <input type="checkbox" role="switch" className="w-5 h-5 accent-green-700" disabled={!widget || busy}
        checked={!!widget?.enabled} onChange={event => change({enabled: event.target.checked})}/>
    </label>
    {widget?.enabled && (widget.installed
      ? <p className="font-semibold text-green-800"><i className="bi bi-check-circle mr-1" aria-hidden="true" />Widget on home screen</p>
      : <>
        <button type="button" className="btn-primary w-full" disabled={busy} onClick={() => change({pin: true})}>Add to home screen</button>
        <p>Or press and hold an empty space on your home screen, choose Widgets, then drag TaskFlow into place.</p>
      </>)}
    {message && <p role="status">{message}</p>}
  </section>
}
