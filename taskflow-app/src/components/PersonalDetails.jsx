import { useRef, useState } from 'react'
import { useStore } from '../store/useStore'
import { credentials } from '../lib/access'
import { updateProfile } from '../lib/api'
import { passwordHint } from '../lib/enrollment'
import { staffLocations } from '../lib/staffLocations'
import { logout } from '../lib/logout'

export default function PersonalDetails({ session, preview, onDraft, onSaving }) {
  const initial = () => ({
    name:session.Name || '', email:session.Email || '', designation:session.Designation || '',
    unit:session.Unit || session.Office || '', password:'', confirm:'',
  })
  const [values, setValues] = useState(initial)
  const [visible, setVisible] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const [saving, setSaving] = useState(false)
  const pending = useRef(false)
  const google = session.authMethod === 'google'
  const director = session.Role === 'Director'
  const location = staffLocations(session.Role, initial().unit)
  const signsOut = !!values.password || values.email.trim() !== initial().email
  function field(key) {
    return { id:'pf-'+key, value:values[key], onChange:e=>{
      const next = { ...values, [key]:e.target.value }
      setValues(next)
      setError('')
      setSaved(false)
      const original = initial()
      onDraft(Object.keys(original).some(k=>original[k] !== next[k]))
    } }
  }
  async function submit(event) {
    event.preventDefault()
    if (pending.current || preview) return
    const name = values.name.trim(), email = values.email.trim(), designation = values.designation.trim()
    if (!name) return setError('Full name is required.')
    if (!google && values.password && passwordHint(values.password)) return setError(passwordHint(values.password))
    if (!google && values.password !== values.confirm) return setError('Passwords do not match.')
    const token = credentials()
    const unit = director && values.unit !== initial().unit ? values.unit : undefined
    pending.current = true
    setSaving(true)
    onSaving(true)
    setError('')
    setSaved(false)
    try {
      await updateProfile(session.ID, {
        name, email: email || (session.Email ? '' : null), designation, unit,
        password: !google && values.password || undefined,
      })
      const store = useStore.getState()
      if (store.session?.ID !== session.ID || credentials() !== token) return
      if (signsOut) return await logout()
      const changes = { Name:name, Designation:designation, ...(unit === undefined ? {} : { Unit:unit, Office:unit }) }
      store.updateSession(changes)
      store.setGlobalData(data=>({ ...data, users:data.users.map(u=>u.ID===session.ID ? {...u,...changes} : u) }))
      setValues({ ...values, name, email, designation, password:'', confirm:'' })
      setVisible(false)
      onDraft(false)
      setSaved(true)
    } catch {
      setError('Could not save your details. Check your information and connection, then try again.')
    } finally {
      pending.current = false
      setSaving(false)
      onSaving(false)
    }
  }

  return <form className="personal-form" onSubmit={submit}>
    <h2>Personal details</h2>
    <fieldset disabled={saving || preview}>
      <div className="pf-fields">
        <label>Full name<input {...field('name')} autoComplete="name" required /></label>
        <label>Email address<input {...field('email')} type="email" autoComplete="email" disabled={google} /></label>
        <label>Designation / Position<input {...field('designation')} autoComplete="organization-title" /></label>
        <label>{location.label}<select {...field('unit')} disabled={!director}>
          <option value="" disabled>Unassigned</option>
          {location.options.map(u=><option key={u} value={u}>{u}</option>)}
        </select></label>
      </div>
      {!director && <p>Your Director assigns your unit or office.</p>}
      {google ? <p>Google manages your sign-in email and password.</p> :
        <details className="pf-security">
          <summary>Change password</summary>
          <div className="pf-fields">
            <label>New password<input {...field('password')} autoComplete="new-password" type={visible?'text':'password'} /></label>
            <label>Confirm password<input {...field('confirm')} autoComplete="new-password" type={visible?'text':'password'} /></label>
          </div>
          <label className="flex gap-2 items-center"><input type="checkbox" checked={visible}
            onChange={event=>setVisible(event.target.checked)} /> Show passwords</label>
        </details>}
      {signsOut && <p>Changing your email or password signs you out. Sign in again after saving.</p>}
    </fieldset>
    <div className="pf-actions">
      {error && <p role="alert">{error}</p>}
      {saved && <p role="status">Personal details saved.</p>}
      <button data-tour="save-profile" type="submit" className="btn-primary" disabled={saving || preview}>
        {saving ? 'Saving…' : 'Save changes'}
      </button>
    </div>
  </form>
}
