import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { administratorID } from '../lib/administrator'
import { passwordHint } from '../lib/enrollment'
import DialogSurface from './DialogSurface'

export default function AccountRecovery({ initialID, onClose, onSuccess }) {
  const [id, setID] = useState(initialID)
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [visible, setVisible] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(event) {
    event.preventDefault()
    const hint = passwordHint(password)
    if (hint) return setError(hint)
    if (password !== confirm) return setError('The passwords do not match.')
    setBusy(true)
    setError('')
    const staff = administratorID(id) || id.trim()
    try {
      const { data, error } = await supabase.rpc('taskflow_finish_recovery', {
        p_id: staff, p_code: code.trim(), p_password: password,
      })
      if (error) throw error
      if (!data) return setError('Code invalid or expired. Request a new code from your agency operator.')
      onSuccess(staff)
    } catch (err) {
      setError(err.code === 'P0001' ? err.message : 'Unable to set your password. Check your connection and try again.')
    } finally { setBusy(false) }
  }
  return <div className="fixed inset-0 z-modal bg-black/60 flex items-center justify-center p-4">
    <DialogSurface aria-label="Set password" onDismiss={onClose} className="bg-white w-full max-w-md rounded-2xl shadow-xl p-6 max-h-[90dvh] overflow-auto">
      <h2 className="text-lg font-bold text-green-900">Set your password</h2>
      <p className="text-sm text-slate-600 my-3">For first access or a password reset, get a private code from your agency operator. It expires in 30 minutes. Google-only accounts use Google recovery.</p>
      <form onSubmit={submit} className="space-y-3">
        <label className="block text-sm">Employee ID or username<input className="input" required autoComplete="username" value={id} onChange={e => setID(e.target.value)} /></label>
        <label className="block text-sm">One-time code<input className="input" required autoComplete="one-time-code" value={code} onChange={e => setCode(e.target.value)} /></label>
        <label className="block text-sm">New password · At least 15 characters<input className="input" required minLength={15} autoComplete="new-password" type={visible ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)} /></label>
        <label className="block text-sm">Repeat password<input className="input" required autoComplete="new-password" type={visible ? 'text' : 'password'} value={confirm} onChange={e => setConfirm(e.target.value)} /></label>
        <button type="button" className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-800 min-h-10"
          aria-pressed={visible} onClick={() => setVisible(show => !show)}>
          <i className={visible ? 'bi bi-eye-slash' : 'bi bi-eye'} aria-hidden="true" />
          {visible ? 'Hide passwords' : 'Show passwords'}
        </button>
        {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
        <div className="flex gap-3 justify-end">
          <button className="btn-secondary" type="button" disabled={busy} onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={busy}>Set password</button>
        </div>
      </form>
    </DialogSurface>
  </div>
}
