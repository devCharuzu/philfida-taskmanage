import { useEffect, useRef, useState } from 'react'
import { getSignedFileUrl } from '../lib/api'

export const isImagePath = path => /\.(jpe?g|png|gif|webp|svg|avif|bmp)(\?|$)/i.test(path)

export function AttachmentPicker({ accept, setFiles, disabled, compact = false }) {
  const photos = useRef(null)
  const documents = useRef(null)
  function add(event) {
    const selected = Array.from(event.target.files)
    event.target.value = ''
    if (selected.length) setFiles(current => [...current, ...selected])
  }

  return (
    <div className={'flex items-center flex-shrink-0 ' + (compact ? 'gap-1' : 'gap-2 flex-wrap')}>
      <button type="button" aria-label="Add photos" disabled={disabled} onClick={() => photos.current.click()}
        className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl bg-green-50 px-3 text-xs font-semibold text-green-800 hover:bg-green-100 disabled:opacity-50">
        <i className="bi bi-image text-base" aria-hidden="true" /> Photos
      </button>
      <input ref={photos} type="file" accept="image/*" multiple hidden disabled={disabled} onChange={add} />
      <button type="button" aria-label={compact ? 'Attach file' : 'Attach files'} title="Attach file"
        disabled={disabled} onClick={() => documents.current.click()}
        className={'inline-flex h-11 items-center justify-center gap-1.5 rounded-xl text-slate-600 hover:bg-slate-100 disabled:opacity-50 ' +
          (compact ? 'w-10' : 'border border-slate-200 px-3 text-xs font-semibold')}>
        <i className="bi bi-paperclip text-lg" aria-hidden="true" />{!compact && 'Attach files'}
      </button>
      <input ref={documents} type="file" accept={accept} multiple hidden disabled={disabled} onChange={add} />
    </div>
  )
}

function LocalPreview({ file }) {
  const [src, setSrc] = useState('')
  useEffect(() => {
    if (!file.type.startsWith('image/') && !isImagePath(file.name)) { setSrc(''); return }
    const url = URL.createObjectURL(file)
    setSrc(url)
    return () => URL.revokeObjectURL(url)
  }, [file])
  return src
    ? <img alt={file.name} src={src} onError={() => setSrc('')} className="h-12 w-12 flex-shrink-0 rounded-lg object-cover" />
    : <i className="bi bi-paperclip text-slate-500" aria-hidden="true" />
}

export function SelectedFiles({ files, setFiles, disabled }) {
  if (!files.length) return null
  return (
    <ul aria-label="Selected attachments" className="flex min-w-0 max-w-full gap-2 overflow-x-auto py-2">
      {files.map((file, index) => (
        <li key={index + '-' + file.name} className="flex flex-shrink-0 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 pl-2 py-1.5">
          <LocalPreview file={file} />
          <span className="max-w-[120px] truncate text-xs text-slate-700">{file.name}</span>
          <button type="button" aria-label={'Remove ' + file.name} disabled={disabled}
            onClick={() => setFiles(current => current.filter((_, i) => i !== index))}
            className="h-10 w-10 text-slate-500 hover:text-red-600">
            <i className="bi bi-x-lg" aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
  )
}

// Only the storage path is persisted. Resolve a fresh URL when the viewer opens.
export function useAttachmentUrl(path) {
  const [result, setResult] = useState(null)
  useEffect(() => {
    let active = true
    getSignedFileUrl(path).catch(() => '').then(url => {
      if (active) setResult({ path, url })
    })
    return () => { active = false }
  }, [path])
  return result?.path === path ? result.url : null
}

export function ImagePreview({ path, name, compact = false }) {
  const url = useAttachmentUrl(path)
  const [failed, setFailed] = useState(false)
  if (url === null) return <span className="text-xs">Loading photo…</span>
  if (!url || failed) return <span className="text-xs">Open {name}</span>
  return <img src={url} alt={name} onError={() => setFailed(true)}
    className={compact ? 'h-12 w-12 rounded-lg object-cover' : 'max-w-full w-[200px] sm:w-[240px] rounded-lg border border-black/10 hover:opacity-90'} />
}
