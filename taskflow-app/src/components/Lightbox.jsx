import { android, openFile } from '../lib/platform'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { isImagePath, useAttachmentUrl } from './Attachments'

const ICON_MAP = { pdf:'📄', doc:'📝', docx:'📝', xls:'📊', xlsx:'📊', ppt:'📑', pptx:'📑', zip:'🗜️', txt:'📃', mp4:'🎬', mp3:'🎵', mov:'🎬', avi:'🎬', csv:'📊' }

export default function Lightbox({ file, onClose }) {
  if (!file) return null
  const { url: path, name } = file
  const isImage = isImagePath(path)
  const ext = path.split('?')[0].split('.').pop().toLowerCase()

  const signedUrl = useAttachmentUrl(path)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    function handler(e) { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  }, [onClose])

  async function handleDownload() {
    if (!signedUrl) return
    if (android) return openFile(signedUrl)
    try {
      const res = await fetch(signedUrl, { mode: 'cors' })
      const blob = await res.blob()
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob); a.download = name
      document.body.appendChild(a); a.click()
      document.body.removeChild(a); URL.revokeObjectURL(a.href)
    } catch (error) { openFile(signedUrl) }
  }

  return createPortal(
    <div role="dialog" aria-label="Attachment" className="fixed inset-0 bg-black/90 z-[9999] flex flex-col items-center justify-center p-4 backdrop-blur-sm" onClick={e => e.target === e.currentTarget && onClose()}>
      <button aria-label="Close attachment" onClick={onClose} className="absolute top-4 right-5 text-white/70 hover:text-white text-3xl leading-none font-light">&times;</button>

      {signedUrl === '' || failed
        ? <div role="alert" className="text-white">Preview unavailable. Close and reopen the file to try again.</div>
        : isImage
        ? (signedUrl ? <img onError={() => setFailed(true)} src={signedUrl} alt={name} className="max-w-[88vw] max-h-[68vh] rounded-lg shadow-2xl object-contain" /> : <div className="text-white animate-pulse">Loading image...</div>)
        : <div className="text-6xl mb-2">{ICON_MAP[ext] || '📎'}</div>
      }

      <p className="text-slate-400 text-xs mt-3 text-center max-w-xs break-all">{name}</p>

      <div className="flex gap-3 mt-4">
        <button onClick={() => signedUrl && openFile(signedUrl)} className="btn-primary flex items-center gap-2 text-sm" disabled={!signedUrl}>
          <i className="bi bi-eye-fill" /> View
        </button>
        <button onClick={handleDownload} className="btn-success flex items-center gap-2 text-sm" disabled={!signedUrl}>
          <i className="bi bi-download" /> Download
        </button>
      </div>
    </div>,
    document.body
  )
}
