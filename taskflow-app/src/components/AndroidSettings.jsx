import { QRCodeSVG } from 'qrcode.react'
import { useEffect, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { App } from '@capacitor/app'
import { android, pilot, openFile, pushConfigured, site } from '../lib/platform'
import { alertChoices, enableAlerts, testAlert, clearAndroid } from '../lib/android'
import { credentials } from '../lib/access'
import { staffAction } from '../lib/api'

async function releaseInfo(download = false) {
  if (pilot) return { release: null }
  const response = await fetch(site + '/api/android-release', {
    method: 'POST', redirect: 'error',
    headers: { Authorization: 'Bearer ' + credentials(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ download }),
  })
  if (!response.ok) throw Error('Download unavailable')
  return response.json()
}

export function Release({ page = false }) {
  const [release, setRelease] = useState()
  const [build, setBuild] = useState(0)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    Promise.all([releaseInfo(), android ? App.getInfo() : null])
      .then(([info, app]) => {
        if (!active) return
        setBuild(Number(app?.build || 0))
        setRelease(info.release)
      })
      .catch(() => { if (active) setError('Could not check Android releases.') })
    return () => { active = false }
  }, [])
  async function download() {
    setError('')
    try {
      const info = await releaseInfo(true)
      if (!info.url || info.release?.sha256 !== release.sha256) throw Error()
      if (android) await openFile(info.url)
      else window.location.assign(info.url)
    } catch { setError('Download unavailable. Refresh and try again.') }
  }
  return <div className="mt-3 space-y-2 text-xs text-slate-600">
    {error && <p role="status">{error}</p>}
    {!error && release === undefined && <p>Checking Android releases…</p>}
    {release === null && <p>No Android release is available yet.</p>}
    {release && (build >= release.version_code ? <p>TaskFlow is up to date.</p> : <>
      {android && build < release.minimum_code && <p className="font-semibold text-amber-800">This version is no longer supported. Please update TaskFlow.</p>}
      <button className="btn-primary w-full" onClick={download}>
        <i className="bi bi-android2" aria-hidden="true" /> {android ? 'Update TaskFlow' : 'Download Android app'}
      </button>
      <p>Version {release.version_name} · {(release.bytes / 1048576).toFixed(1)} MB</p>
      <p>{release.notes}</p>
      <details><summary>Verify SHA-256</summary><code className="break-all">{release.sha256}</code></details>
      {!android && <>
        {!page && <a className="block underline" href="/android">Installation guide</a>}
        <details className="mt-2">
          <summary>Open on another phone</summary>
          <QRCodeSVG title="TaskFlow staff download page" className="mt-2" value={window.location.origin + '/android'} size={152} marginSize={4} />
        </details>
      </>}
    </>)}
  </div>
}

export function DownloadPage({ session, hydrated }) {
  useEffect(() => {
    if (hydrated && session) sessionStorage.removeItem('taskflow_download')
  }, [session, hydrated])
  if (!hydrated) return null
  if (!session) {
    sessionStorage.setItem('taskflow_download', '1')
    return <Navigate to="/" replace />
  }
  return <main className="min-h-screen bg-[#053e32] p-5 flex items-center justify-center">
    <section className="rounded-2xl bg-white p-6 w-full max-w-md">
      <img src="/philfida-seal.webp" width="56" alt="PhilFIDA" />
      <h1 className="font-bold text-xl mt-4">TaskFlow for Android</h1>
      <Release page />
      <p className="my-4 text-sm text-slate-600">On an approved phone, open the downloaded APK and confirm installation. Sign in and choose your alerts in Settings. If installation is blocked, use TaskFlow in your browser and contact your office administrator.</p>
      <Link className="font-semibold text-green-800" to="/">Back to TaskFlow</Link>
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
    <button className="font-semibold text-green-800" disabled={busy} onClick={() => run(async () => {
      if (!window.confirm('Sign out other sessions and disable all Android alerts for this account?')) return
      await staffAction('revoke-all')
      await clearAndroid(true)
      return 'Other sessions and Android alerts have been revoked.'
    })}>Revoke alerts and sign out other devices</button>
    {message && <p role="status">{message}</p>}
  </section>
}
