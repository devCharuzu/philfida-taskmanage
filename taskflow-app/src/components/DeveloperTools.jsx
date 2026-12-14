import { useState } from 'react'
import { App } from '@capacitor/app'
import { useStore } from '../store/useStore'
import { staffAction } from '../lib/api'
import { android } from '../lib/platform'
import { testAlert } from '../lib/android'
import { showLocalNotification } from '../lib/notifications'

export default function DeveloperTools({ region }) {
  const sync = useStore(s => s.globalData.lastSync)
  const [data, setData] = useState(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  async function check(alert = false) {
    setBusy(true)
    setNote('')
    try {
      if (alert) {
        if (android) await testAlert()
        else if (!await showLocalNotification('TaskFlow', 'Test alert on this device.')) throw Error('Enable desktop alerts first.')
        setNote('Test requested on this device.')
        return
      }
      window.dispatchEvent(new Event('taskflow-sync'))
      const info = await staffAction('diagnostics')
      const client = android ? await App.getInfo() : null
      setData({ ...info, build: client ? 'Android ' + client.version + ' (' + client.build + ')' : 'Web 1.9.4 · ' + (import.meta.env.VITE_WEB_REVISION || 'production') })
    } catch (error) {
      if (!alert) setData(null)
      setNote(alert ? 'Check your alert settings and wait 30 seconds between tests.' : 'Unable to reach the regional service.')
    } finally { setBusy(false) }
  }
  const report = data && JSON.stringify({ region, build: data.build, checkedAt: data.checkedAt, lastSync: sync,
    sessions: data.sessions, alerts: data.alerts }, null, 2)
  return <details open className="mt-3 rounded-xl border border-slate-200 p-3.5 text-xs text-slate-600 space-y-3"
    onToggle={event => { if (event.currentTarget.open && !data && !busy) check() }}>
    <summary className="font-semibold text-sm text-slate-800 cursor-pointer">Developer tools</summary>
    <p className="font-semibold">{region} · {busy ? 'Checking…' : data ? 'Connected at ' + new Date(data.checkedAt).toLocaleTimeString() : 'No result'}</p>
    {data && <>
      <p>{data.build} · Last sync {sync ? new Date(sync).toLocaleTimeString() : 'pending'}</p>
      <p>{data.sessions} active sessions · Android alerts in 24 hours · {data.alerts.accepted} accepted · {data.alerts.waiting} waiting</p>
    </>}
    <div className="flex flex-wrap gap-3 text-green-800 font-bold">
      <button disabled={busy} onClick={() => check()}>Refresh</button>
      <button disabled={busy} onClick={() => check(true)}>Test this device</button>
      {report && <a download="taskflow-diagnostics.json" href={'data:application/json;charset=utf-8,' + encodeURIComponent(report)}>Export summary</a>}
    </div>
    {note && <p role="status">{note}</p>}
    {data && <details><summary className="font-bold cursor-pointer">Recent regional activity</summary>
      <ol className="max-h-56 overflow-y-auto">{data.events.map((event,i) => <li className="py-2 border-b break-words" key={i}>
        <strong>{event.action} · {event.outcome}</strong>
        <div>{event.actor}{event.subject && ' → ' + event.subject}</div>
        <time>{new Date(event.at_time).toLocaleString()}</time>
      </li>)}</ol></details>}
  </details>
}
