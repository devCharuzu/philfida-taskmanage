import { useRef, useState } from 'react'

// Only fall back to a name for older messages and dispatches without an ID.
export function rosterUser(users, id, name) {
  if (id) return users.find(user => String(user.ID) === String(id))
  if (!name) return
  const matches = users.filter(user => user.Name?.trim() === name.trim())
  if (matches.length === 1) return matches[0]
}

export function Avatar({ photo, name, className = 'desk-initials' }) {
  const [broken, setBroken] = useState(null)
  const initials = name?.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('')
  return <span className={className} aria-hidden="true">
    {photo && photo !== broken && /^data:image\/(jpeg|png|webp);base64,/.test(photo)
      ? <img alt="" src={photo} className="rounded-full w-full h-full object-cover" onError={() => setBroken(photo)} />
      : initials || '?'}
  </span>
}

async function preparePhoto(file) {
  if (file.size > 10 * 1024 * 1024) throw Error('Choose a photo of 10 MB or less.')
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw Error('Choose a JPG, PNG or WebP image.')
  let bitmap
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
    const size = Math.min(bitmap.width, bitmap.height)
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = Math.min(size, 320)
    const context = canvas.getContext('2d')
    context.fillStyle = 'white'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(bitmap, (bitmap.width - size) / 2, (bitmap.height - size) / 2, size, size, 0, 0, canvas.width, canvas.height)
    // Only the small square portrait leaves the device. Drop the original file and its metadata.
    for (const quality of [0.86, 0.7, 0.5]) {
      const data = canvas.toDataURL('image/jpeg', quality)
      if (data.startsWith('data:image/jpeg;base64,') && data.length <= 131072) return data
    }
    throw Error()
  } catch {
    throw Error('Could not open this photo. Try a different JPG, PNG or WebP.')
  } finally {
    bitmap?.close()
  }
}

export default function ProfilePhoto({ photo, name, onChange, onSave, onBusy }) {
  const input = useRef(null)
  const [pending, setPending] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const draft = pending ?? photo
  function change(value) {
    setSaved(false)
    setError('')
    if (onChange) onChange(value)
    else setPending(value)
  }
  async function run(action) {
    setError('')
    setSaved(false)
    setBusy(true)
    onBusy?.(true)
    try { await action() }
    catch (err) { setError(err.message || 'Could not save your photo. Try again.') }
    finally { setBusy(false); onBusy?.(false) }
  }

  return <section aria-label="Profile photo" className="mb-4">
    <div className="flex items-center gap-4">
      <Avatar photo={draft} name={name} className="flex items-center justify-center flex-shrink-0 rounded-full bg-emerald-50 text-emerald-800 font-bold w-20 h-20 text-xl" />
      <div className="min-w-0">
        <input hidden ref={input} type="file" aria-label="Choose profile photo" accept="image/jpeg,image/png,image/webp"
          onChange={event => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file) run(async () => change(await preparePhoto(file)))
          }} />
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          <button className="text-sm text-emerald-800 font-bold py-1" type="button" disabled={busy} onClick={() => input.current.click()}>
            <i className="bi bi-camera mr-1" aria-hidden="true" />{draft ? 'Change photo' : 'Add photo'}
          </button>
          {draft && <button className="text-xs text-red-700" disabled={busy} type="button" onClick={() => change('')}>Remove</button>}
        </div>
        <p className="text-xs text-slate-500 mb-0">JPG, PNG or WebP · Up to 10 MB</p>
      </div>
    </div>
    {pending !== null && <div className="flex gap-3 mt-3">
      <button type="button" className="btn-primary text-sm" disabled={busy} onClick={() => run(async () => {
        await onSave(pending)
        setPending(null)
        setSaved(true)
      })}>{pending ? 'Save photo' : 'Remove photo'}</button>
      <button type="button" className="text-sm" disabled={busy} onClick={() => change(null)}>Cancel</button>
    </div>}
    {error && <p role="alert" className="text-xs text-red-700 mt-2">{error}</p>}
    {saved && <p role="status" className="text-xs text-emerald-800 mt-2">Profile photo updated.</p>}
  </section>
}
