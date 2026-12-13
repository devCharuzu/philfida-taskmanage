import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import DialogSurface from './DialogSurface'
import { credentials } from '../lib/access'
import { supabase } from '../lib/supabase'
import { outcomes, deviceChecks, phoneReport, recordObservation } from '../lib/phoneTests'

const time = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Manila', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit',
})
const kinds = { chat: 'Chat', task: 'Task', test: 'Test' }

function receipt(row) {
  if (row.state === 'pending') return row.attempts ? 'Sending or retrying' : 'Queued'
  if (row.state === 'stopped') return 'Stopped'
  return 'Accepted in ' + ((Date.parse(row.accepted) - Date.parse(row.created)) / 1000).toFixed(1) + 's'
}

function loadLog(key) {
  try {
    const rows = JSON.parse(localStorage.getItem(key) || '{}')
    if (rows && typeof rows === 'object' && !Array.isArray(rows)) return rows
  } catch { /* A private browser may prevent storage. */ }
  return {}
}

function exportLog(report) {
  const link = document.createElement('a')
  link.download = 'taskflow-phone-tests.json'
  link.href = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }))
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

function PhoneHistory({ staff, log, record }) {
  const [status, setStatus] = useState(null)
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    let active = true
    let timer
    async function load() {
      if (!document.hidden) {
        try {
          const { data, error } = await supabase.rpc('taskflow_pilot_phone_status', {
            p_token: credentials(), p_staff: staff,
          })
          if (error || !data?.channels) throw Error()
          if (active) { setStatus(data); setFailed(false) }
        } catch { if (active) setFailed(true) }
      }
      if (active) timer = setTimeout(load, 10000)
    }
    load()
    return () => { active = false; clearTimeout(timer) }
  }, [staff, retry])
  if (failed) return <div role="alert" className="p-4 text-amber-900">
    Cannot check the staging queue. Check your connection and sign-in.
    <button className="ml-2 underline" onClick={() => setRetry(n => n+1)}>Retry</button>
  </div>
  if (!status) return <p className="p-4" role="status">Checking staging…</p>
  const { channels, recent } = status
  return <>
    <div className="rounded-xl bg-green-50 p-3 text-green-900 text-sm">
      <div className="flex flex-wrap gap-x-4 gap-y-1 font-semibold">
        <span>{channels.active} active {channels.active === 1 ? 'phone' : 'phones'}</span>
        <span>Tasks {channels.tasks}</span><span>Chat {channels.chats}</span>
      </div>
      {channels.active === 0 && <p className="mt-1">Sign in on Android and enable alerts in My profile → Settings.</p>}
      {channels.active > 1 && <p className="mt-1">Each phone gets a separate row. Use one phone per test account to distinguish results.</p>}
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-base font-bold">Recent alerts</h3>
      <span className="text-xs text-slate-600">Manila time · Last 48 hours · Refreshes every 10s</span>
    </div>
    <p className="text-xs text-slate-600">Firebase acceptance confirms the send request. Record what appeared on the phone and where the tap took you.</p>
    {!recent.length && <p className="py-4 text-sm">No recent Android alerts for this account.</p>}
    <ul className="divide-y divide-slate-200 mb-0 pl-0">
      {recent.map(row => {
        const stamp = time.format(new Date(row.created))
        return <li key={row.ref} className="grid grid-cols-2 gap-2 py-3 items-center sm:grid-cols-[1fr_1fr_13.5rem]">
          <div><strong className="text-sm">{kinds[row.kind]}</strong>
            <time className="block text-xs tabular-nums text-slate-600" dateTime={row.created}>{stamp}</time>
          </div>
          <div className="text-sm">{receipt(row)}
            <span className="block text-xs text-slate-600">{row.attempts} {row.attempts === 1 ? 'attempt' : 'attempts'}</span>
          </div>
          {row.kind === 'test' ? <span className="text-xs text-slate-600 col-span-2 sm:col-span-1">Setup check only</span> :
            <select className="col-span-2 sm:col-span-1 min-w-0 w-full rounded-lg border border-slate-300 bg-white px-2 h-10 text-sm"
              aria-label={kinds[row.kind] + ' result ' + stamp} value={log[row.ref]?.outcome || ''}
              onChange={e => record(row, e.target.value)}>
              <option value="">Unrecorded</option>
              {Object.entries(outcomes).map(([value,label]) => <option key={value} value={value}>{label}</option>)}
            </select>}
        </li>
      })}
    </ul>
  </>
}

export default function PilotPhoneTests({ director, users, onClose }) {
  const accounts = users.filter(u => u.AccountStatus === 'Active')
  const [choice, setChoice] = useState('')
  const staff = accounts.find(u => u.ID === choice)?.ID || accounts.find(u => u.Role === 'Employee')?.ID || accounts[0]?.ID
  const key = 'taskflow_phone_tests_v1_' + director
  const [log, setLog] = useState(() => loadLog(key))
  const [saveError, setSaveError] = useState(false)
  const checkKey = 'taskflow_device_checks_v1_' + director
  const [checks, setChecks] = useState(() => loadLog(checkKey))
  const report = phoneReport(log, checks)
  const { summary } = report
  const passed = report.checks.filter(check => check.result === 'passed').length
  const failed = report.checks.filter(check => check.result === 'failed').length
  function save(nextLog, nextChecks) {
    setLog(nextLog)
    setChecks(nextChecks)
    try {
      localStorage.setItem(key, JSON.stringify(nextLog))
      localStorage.setItem(checkKey, JSON.stringify(nextChecks))
      setSaveError(false)
    } catch { setSaveError(true) }
  }
  function record(row, outcome) {
    save(recordObservation(log, row, outcome), checks)
  }
  return createPortal(
    <div className="fixed inset-0 z-[9999] grid place-items-center bg-black/50 p-3" onClick={e => e.target === e.currentTarget && onClose()}>
      <DialogSurface aria-label="Phone tests" onDismiss={onClose}
        className="w-full max-w-2xl min-w-0 max-h-[92dvh] overflow-hidden flex flex-col bg-white rounded-2xl shadow-xl">
        <div className="bg-green-900 text-white px-5 py-4 flex gap-3 items-center">
          <i aria-hidden="true" className="bi bi-phone text-xl" />
          <h2 className="text-lg text-white font-bold flex-1">Phone tests</h2>
          <span className="text-xs text-green-100">Staging</span>
          <button aria-label="Close phone tests" onClick={onClose} className="w-9 h-9 rounded-lg hover:bg-white/10"><i className="bi bi-x-lg" /></button>
        </div>
        <div className="min-h-0 overflow-auto space-y-3 p-4 sm:p-5">
          <div className="flex flex-wrap gap-3 items-center justify-between">
            <h3 className="text-base font-bold">Recorded on this browser</h3>
            <button className="text-sm font-semibold text-green-700 disabled:opacity-50" disabled={!summary.total && !passed && !failed} onClick={() => exportLog(phoneReport(log, checks))}>
              <i aria-hidden="true" className="bi bi-download mr-2" />Export results
            </button>
          </div>
          <div className="text-sm flex flex-wrap gap-x-5 gap-y-1 tabular-nums">
            <strong>{summary.total} / 40 checked</strong>
            <span>{summary.onTime} on time</span><span>{summary.problems} duplicate or routing issues</span>
          </div>
          <div className="w-full rounded-full overflow-hidden bg-slate-100 h-2" role="progressbar"
            aria-label="Phone tests recorded" aria-valuenow={Math.min(40,summary.total)} aria-valuemin={0} aria-valuemax={40}>
            <div className="h-full rounded-full bg-green-700" style={{ width: Math.min(100,summary.total * 2.5) + '%' }} />
          </div>
          <p className="text-xs text-slate-600">{summary.met ? 'Recorded sample meets the delivery target.' :
            'Count only connected phones with alerts enabled and normal power settings. Check both tasks and chats. Aim for 95% within 60 seconds, with no duplicates or incorrect destinations.'}</p>
          <details className="rounded-xl border border-slate-200 px-3 text-sm">
            <summary className="cursor-pointer py-3 font-semibold">Device checks · {passed} / {report.checks.length} passed
              {!!failed && <span className="text-red-700"> · {failed} failed</span>}
            </summary>
            <p className="text-xs text-slate-600">Record physical tests across the pilot group. These checks are separate from the 40 alerts.</p>
            <div className="divide-y divide-slate-100">
              {Object.entries(deviceChecks).map(([id, label]) => <label key={id}
                className="grid grid-cols-[1fr_7rem] gap-3 items-center py-2">
                {label}
                <select className="rounded-lg border border-slate-300 bg-white px-2 h-10" aria-label={label}
                  value={checks[id] || ''} onChange={e => save(log,{...checks,[id]:e.target.value})}>
                  <option value="">Pending</option><option value="passed">Passed</option><option value="failed">Failed</option>
                </select>
              </label>)}
            </div>
          </details>
          <label className="block text-sm font-semibold pt-2">Staging account
            <select className="block w-full mt-1 border border-slate-300 rounded-lg bg-white h-11 px-3 font-normal" value={staff || ''} onChange={e => setChoice(e.target.value)}>
              {accounts.map(u => <option key={u.ID} value={u.ID}>{u.Name} · {u.Role === 'Employee' ? 'Unit Personnel' : u.Role}
                {accounts.some(other => other.ID !== u.ID && other.Name === u.Name) ? ' · ' + u.ID : ''}
              </option>)}
            </select>
          </label>
          {saveError && <p role="alert" className="text-amber-900">Browser storage unavailable. Export results before closing.</p>}
          {staff && <PhoneHistory key={staff} staff={staff} log={log} record={record} />}
        </div>
      </DialogSurface>
    </div>, document.body,
  )
}
