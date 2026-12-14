import { useEffect, useRef, useState } from 'react'
import { feedback } from '../lib/api'
import { useStore } from '../store/useStore'
import { Avatar } from './ProfilePhoto'
import DialogSurface from './DialogSurface'

const imagePrefix = 'data:image/jpeg;base64,'
const allowed = ['image/png', 'image/jpeg', 'image/webp']

// Keep the whole screen, strip metadata and bound memory before sending the report.
async function screenshot(file) {
  if (file.size > 5 * 1024 * 1024) throw Error('Each screenshot must be 5 MB or less.')
  if (!allowed.includes(file.type)) throw Error('Choose a PNG, JPG or WebP screenshot.')
  let bitmap
  try {
    bitmap = await createImageBitmap(file)
    const scale = Math.min(1, 2560 / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const context = canvas.getContext('2d')
    context.fillStyle = 'white'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    for (const quality of [0.9, 0.75, 0.55]) {
      const data = canvas.toDataURL('image/jpeg', quality)
      if (data.startsWith(imagePrefix) && data.length <= 6990508) return data
    }
    throw Error()
  } catch {
    throw Error('Could not read this image. Choose a different screenshot.')
  } finally { bitmap?.close() }
}

function Compose({ region, sent }) {
  const [kind, setKind] = useState('Suggestion')
  const [title, setTitle] = useState('')
  const [subject, setSubject] = useState('')
  const [shots, setShots] = useState([])
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [success, setSuccess] = useState(false)
  const picker = useRef(null)
  const retry = useRef(null)

  async function attach(event) {
    const files = Array.from(event.target.files)
    event.target.value = ''
    setSuccess(false)
    setError('')
    if (files.length + shots.length > 5) return setError('Attach up to five screenshots per report.')
    setBusy('Preparing screenshots…')
    try {
      const next = []
      for (const file of files) next.push(await screenshot(file))
      setShots([...shots, ...next])
    } catch (err) { setError(err.message) }
    finally { setBusy('') }
  }

  async function send(event) {
    event.preventDefault()
    if (busy || retry.current?.work) return
    setSuccess(false)
    if (!title.trim() || !subject.trim()) return setError('Enter a title and subject.')
    setBusy('Sending…')
    setError('')
    try {
      await feedback('send', { kind, title:title.trim(), subject:subject.trim(),
        screenshots:shots.map(data => data.slice(imagePrefix.length)) }, retry)
      setShots([])
      setTitle('')
      setSubject('')
      setSuccess(true)
      sent()
    } catch {
      setError('Could not send your report. Check the sent list before retrying.')
    } finally { setBusy('') }
  }

  return <form onSubmit={send} className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 self-start">
    <h2 className="text-lg font-semibold">New report</h2>
    <p className="text-sm text-slate-600 mt-1 mb-4">Sent privately to the {region} Administrator.</p>
    <fieldset disabled={!!busy} className="min-w-0 space-y-4 text-sm" onChange={() => setSuccess(false)}>
      <div className="flex gap-2 rounded-xl bg-slate-100 p-1">
        {['Suggestion', 'Bug'].map(type => <button type="button" key={type} aria-pressed={kind === type}
          onClick={() => { setKind(type); setSuccess(false) }}
          className={'flex-1 rounded-lg py-2.5 font-semibold ' + (kind === type ? 'bg-white shadow-sm text-green-900' : 'text-slate-600')}>
          <i className={'bi mr-1.5 ' + (type === 'Bug' ? 'bi-bug' : 'bi-lightbulb')} aria-hidden="true" />
          {type === 'Bug' ? 'Report a bug' : type}
        </button>)}
      </div>
      <label className="block font-medium">Title
        <input required className="input mt-1" maxLength={150} value={title} onChange={e => setTitle(e.target.value)}
          placeholder={kind === 'Bug' ? 'What went wrong?' : 'What would you improve?'} />
      </label>
      <label className="block font-medium">Subject
        <textarea className="input mt-1 min-h-32 resize-y" value={subject} required maxLength={5000}
          rows={5} onChange={e => setSubject(e.target.value)}
          placeholder={kind === 'Bug' ? 'Describe what you did, what happened and what you expected.' : 'Describe your idea and how it would help.'} />
      </label>
      <div>
        <input hidden type="file" multiple ref={picker} aria-label="Choose screenshots" accept={allowed.join(',')} onChange={attach} />
        <button className="font-semibold text-emerald-800 min-h-10" type="button" disabled={shots.length === 5}
          onClick={() => picker.current.click()}><i className="bi bi-paperclip" aria-hidden="true" /> Attach screenshots ({shots.length}/5)</button>
        <p className="text-xs text-slate-600">Optional · PNG, JPG or WebP · 5 MB each. Hide sensitive details first.</p>
        <div className="flex gap-2 flex-wrap mt-2">
          {shots.map((src,i) => <button key={i} type="button" className="relative" aria-label={'Remove screenshot ' + (i+1)}
            onClick={() => { setShots(shots.filter((_,j) => j !== i)); setError('') }}>
            <img src={src} alt="" className="w-16 h-16 object-contain rounded-lg border" />
            <i className="bi bi-x-circle-fill absolute right-0 top-0 bg-white rounded-full leading-none" aria-hidden="true" />
          </button>)}
        </div>
      </div>
      {error && <p role="alert" className="text-red-800">{error}</p>}
      {success && <p role="status" className="text-green-800">Sent to your regional Administrator.</p>}
      <button className="btn-primary w-full" type="submit">{busy || 'Send report'}</button>
    </fieldset>
  </form>
}

function Report({ item, admin, own, changed, deleted }) {
  const author = useStore(s => s.globalData.users.find(u => u.ID === item.author))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [preview, setPreview] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  async function handle(action, input) {
    setBusy(true)
    setError('')
    try {
      const data = await feedback(action, { id:item.id, ...input })
      if (action === 'image') setPreview(imagePrefix + data)
      else if (action === 'delete') {
        if (data !== true) throw Error()
        deleted()
      } else changed(input.status)
    } catch {
      setError(action === 'delete' ? 'Could not delete this report. Refresh your reports and try again.' : 'Could not complete that request. Try again.')
    } finally { setBusy(false) }
  }
  return <details className="bg-white border border-slate-200 p-4 rounded-xl"
    onToggle={e => { if (!e.currentTarget.open) setConfirmDelete(false) }}>
    <summary className="cursor-pointer list-none">
      <span className="flex items-center gap-2 text-xs font-semibold">
        <span className={item.kind === 'Bug' ? 'text-red-800' : 'text-emerald-800'}>{item.kind}</span>
        <span className="font-normal text-slate-500">{new Date(item.created_at).toLocaleDateString('en-PH',{day:'numeric',month:'short',year:'numeric'})}</span>
        <span className="ml-auto rounded-full px-2 py-1 bg-slate-100">{item.status}</span>
      </span>
      <span className="flex justify-between items-center font-semibold mt-2 gap-3">
        <span className="min-w-0 break-words">{item.title}</span>
        <i className="bi bi-chevron-down text-slate-500 text-xs" aria-hidden="true" />
      </span>
      {admin && <span className="flex items-center gap-2 mt-2 text-sm text-slate-700 break-all">
        <Avatar name={author?.Name || item.author_name} photo={author?.ProfilePic} />
        {author?.Name || item.author_name}{item.author && ' · ' + item.author}
      </span>}
    </summary>
    <p className="whitespace-pre-wrap break-words text-sm mt-4 pt-3 border-t">{item.subject}</p>
    <div className="flex gap-2 flex-wrap">
      {Array.from({length:item.attachments},(_,i) => <button className="text-sm font-medium text-emerald-800 underline min-h-10"
        key={i} disabled={busy} onClick={() => handle('image',{position:i+1})}>Screenshot {i+1}</button>)}
    </div>
    {admin && <label className="block text-sm mt-3">Report status
      <select className="input mt-1" disabled={busy} value={item.status} onChange={e => handle('status',{status:e.target.value})}>
        {['Open','In review','Resolved'].map(value => <option key={value}>{value}</option>)}
      </select>
    </label>}
    {own && <div className="mt-3 pt-2 border-t text-sm">
      {confirmDelete ? <div role="group" aria-label="Confirm deletion" className="pt-1">
        <p className="font-semibold">Delete this {item.kind === 'Bug' ? 'bug report' : 'suggestion'}?</p>
        <p className="mt-1 text-slate-600">This permanently removes the report and any screenshots from your reports and the regional inbox.</p>
        <div className="flex flex-wrap items-center gap-2 mt-3">
          <button disabled={busy} className="min-h-10 px-3 rounded-lg border font-semibold"
            onClick={() => { setConfirmDelete(false); setError('') }}>Cancel</button>
          <button disabled={busy} className="min-h-10 px-3 rounded-lg bg-red-700 text-white font-semibold disabled:opacity-60"
            onClick={() => handle('delete')}>Delete permanently</button>
        </div>
      </div> : <button disabled={busy} className="min-h-10 font-semibold text-red-800 inline-flex items-center gap-2"
        onClick={() => { setConfirmDelete(true); setError('') }}>
        <i className="bi bi-trash3" aria-hidden="true" />Delete report
      </button>}
    </div>}
    {busy && <p role="status">Working…</p>}
    {error && <p role="alert" className="text-red-800">{error}</p>}
    {preview && <div className="fixed inset-0 z-modal bg-black/85 p-4 flex items-center justify-center">
      <DialogSurface aria-label="Screenshot" className="max-w-full" onDismiss={() => setPreview('')}>
        <button className="block ml-auto w-11 h-11 text-white text-xl" aria-label="Close screenshot" onClick={() => setPreview('')}>
          <i className="bi bi-x-lg" aria-hidden="true" />
        </button>
        <div className="max-h-[78dvh] overflow-auto"><img src={preview} className="max-w-none" alt="Attached screenshot" /></div>
      </DialogSurface>
    </div>}
  </details>
}

export default function Suggestions({ session, onCount }) {
  const admin = session.Role === 'Administrator'
  const [items, setItems] = useState([])
  const [offset, setOffset] = useState(0)
  const [refresh, setRefresh] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  function reload(page = 0, message = '') {
    setOffset(page)
    setNotice(message)
    setRefresh(n => n + 1)
  }
  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    feedback('list',{offset}).then(rows => { if (active) setItems(rows) })
      .catch(() => { if (active) setError('Could not load reports. Tap Refresh to try again.') })
      .finally(() => { if (active) setLoading(false) })
    if (admin) feedback('count').then(n => { if (active) onCount(n) }).catch(() => {})
    return () => { active = false }
  }, [offset, refresh, admin, onCount])

  return <div className="w-full mx-auto max-w-5xl p-4 md:p-8">
    <h1 className="mb-5">{admin ? 'Suggestion inbox' : 'Suggestions'}</h1>
    <div className={admin ? 'max-w-3xl' : 'grid gap-6 md:grid-cols-2'}>
      {!admin && <Compose region={session.Region} sent={() => reload()} />}
      <section className="space-y-3 min-w-0">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-semibold text-lg">{admin ? session.Region + ' reports' : 'My reports'}</h2>
          <button className="text-sm text-emerald-800 font-semibold min-h-10" disabled={loading}
            onClick={() => reload()}><i className="bi bi-arrow-clockwise mr-1" aria-hidden="true" />Refresh</button>
        </div>
        {notice && <p role="status" className="text-sm text-emerald-800">{notice}</p>}
        {error ? <p role="alert">{error}</p> : loading ? <p role="status">Loading reports…</p> :
          !items.length ? <p className="bg-white text-slate-600 rounded-xl border p-5 text-sm">
            {offset ? 'No older reports.' : admin ? 'New suggestions and bugs for your region will appear here.' : 'Your sent reports and their status will appear here.'}
          </p> : items.map(item => <Report key={item.id} item={item} admin={admin} own={item.author === session.ID}
            deleted={() => reload(items.length === 1 ? Math.max(0,offset-25) : offset, 'Report deleted.')}
            changed={status => {
              setItems(rows => rows.map(row => row.id === item.id ? {...row,status} : row))
              onCount(n => Math.max(0,n + Number(status === 'Open') - Number(item.status === 'Open')))
            }} />)}
        <div className="flex gap-4 text-emerald-800 font-semibold text-sm">
          {offset > 0 && <button disabled={loading} onClick={() => reload(offset-25)}>Newer reports</button>}
          {items.length === 25 && <button disabled={loading} onClick={() => reload(offset+25)}>Older reports</button>}
        </div>
      </section>
    </div>
  </div>
}
