import { useState, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useStore } from '../store/useStore'
import { getMyAnnouncements, setAnnouncementState } from '../lib/api'
import { openingNotification } from '../lib/alertRoute'

// Keep each notice in the queue once per login. The server stores dismissal.
const OVERVIEW_CHARS = 320

export default function AnnouncementPopup({ onOpenAnnouncements }) {
  const session = useStore(s => s.session)
  const touring = useStore(s => s.tourActive)
  const [queue, setQueue] = useState([])
  const seen = useRef(new Set())
  const [dontShow, setDontShow] = useState(false)
  const [busy, setBusy] = useState(false)

  const [error, setError] = useState('')
  useEffect(() => {
    if (!session?.ID || touring) return
    let active = true
    let fetching = false
    const refresh = async () => {
      if (document.hidden || fetching || openingNotification()) return
      fetching = true
      try {
        const list = await getMyAnnouncements(session.ID)
        if (!active) return
        // Avoid interrupting a draft or opening a second modal on top of a dialog.
        const defer = document.querySelector('[role="dialog"], .news-view, .task-drawer, .calendar-view form')
        setQueue(previous => {
          const current = new Set(previous.map(item => item.ID))
          const pending = list.filter(a => !a.dismissed && !a.archived && !seen.current.has(a.ID)
            && (!defer || current.has(a.ID)))
          return [...previous.filter(a => pending.some(n => n.ID === a.ID)),
            ...pending.filter(a => !current.has(a.ID))]
        })
        if (defer) list.filter(a => a.isRead).forEach(a => seen.current.add(a.ID))
      } catch { /* retry at the next refresh without clearing an existing notice */ }
      finally { fetching = false }
    }
    void refresh()
    const timer = setInterval(refresh, 15000)
    window.addEventListener('taskflow-sync', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      active = false
      clearInterval(timer)
      window.removeEventListener('taskflow-sync', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [session?.ID, touring])

  const item = queue[0]
  useEffect(() => { setDontShow(false); setError('') }, [item?.ID])
  if (!item || touring) return null

  const body = item.Body || ''
  const isLong = body.length > OVERVIEW_CHARS
  const overview = isLong ? body.slice(0, OVERVIEW_CHARS).trimEnd() + '…' : body

  async function acknowledge(open) {
    if (busy) return
    setBusy(true)
    try {
      await setAnnouncementState(item.ID, session.ID, { isRead: true, ...(dontShow ? { dismissed: true } : {}) })
      seen.current.add(item.ID)
      setQueue(items => open ? [] : items.filter(a => a.ID !== item.ID))
      if (open) onOpenAnnouncements?.(item.ID)
    } catch {
      setError('Could not save your choice. Try again or close for now.')
    } finally { setBusy(false) }
  }

  const fmt = (iso) => new Date(iso).toLocaleDateString('en-PH',
    { month: 'short', day: 'numeric', year: 'numeric' })

  return createPortal(
    <>
      <div className="fixed inset-0 z-[9998] bg-slate-900/60 backdrop-blur-sm" />
      <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4">
        <div className="w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-2xl bg-white shadow-2xl">
          <div className="flex items-center gap-3 rounded-t-2xl bg-green-800 px-6 py-4">
            <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-white/15">
              <i className="bi bi-megaphone-fill text-base text-white" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="mb-0 truncate text-[15px] font-semibold leading-tight tracking-tight text-white">
                {item.Title}
              </p>
              <p className="mb-0 mt-0.5 truncate text-[11px] font-medium leading-tight text-green-100/80">
                {item.SenderName} · {fmt(item.CreatedAt)}
                {queue.length > 1 && ` · ${queue.length} remaining`}
              </p>
            </div>
          </div>

          <div className="px-6 py-5">
            <div className="max-h-[42vh] overflow-y-auto whitespace-pre-wrap text-[13.5px] leading-relaxed text-slate-700">
              {overview || <span className="italic text-slate-400">No further details were provided.</span>}
            </div>
            {item.ExpiresAt && (
              <p className="mb-0 mt-3 text-[11px] text-amber-700">
                Shown until {fmt(item.ExpiresAt)}
              </p>
            )}
          </div>

          <div className="border-t border-slate-100 bg-slate-50 px-6 py-4">
            <div className="flex gap-2">
              <button onClick={() => acknowledge(true)} disabled={busy}
                className="flex-1 rounded-lg bg-green-800 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-green-900 disabled:opacity-60">
                Read more
              </button>
              <button onClick={() => acknowledge(false)} disabled={busy}
                className="flex-1 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-800 disabled:opacity-60">
                {queue.length > 1 ? 'Next' : 'Close'}
              </button>
            </div>

            {error && <div role="alert" className="mt-2 text-sm text-red-700">{error}
              <button onClick={() => { seen.current.add(item.ID); setQueue(items => items.slice(1)) }}>Close for now</button>
            </div>}
            <label className="mt-3 flex cursor-pointer items-center justify-center gap-2 text-[11px] font-medium text-slate-500">
              <input type="checkbox" className="h-3.5 w-3.5 accent-green-600"
                checked={dontShow} onChange={e => setDontShow(e.target.checked)} />
              Do not show this announcement again
            </label>
          </div>
        </div>
      </div>
    </>,
    document.body
  )
}
