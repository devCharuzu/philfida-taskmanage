import { useEffect, useRef } from 'react'

// Each portal owns its keyboard boundary. A nested confirmation temporarily
// takes over, then hands focus back to the control that opened it.
const focusable = 'button, a[href], input, textarea, select, summary, [tabindex]'
export default function DialogSurface({ onDismiss, children, ...props }) {
  const surface = useRef(null)
  useEffect(() => {
    const dialog = surface.current
    if (!dialog) return
    const previous = document.activeElement
    if (!dialog.contains(previous)) dialog.focus({ preventScroll: true })
    return () => {
      if (previous?.isConnected) previous.focus({ preventScroll: true })
    }
  }, [])

  function onKeyDown(event) {
    if (event.defaultPrevented || !surface.current.contains(event.target)) return
    if (event.key === 'Escape' && onDismiss) {
      event.stopPropagation()
      onDismiss()
      return
    }
    if (event.key !== 'Tab') return
    const controls = [...surface.current.querySelectorAll(focusable)]
      .filter(el => !el.disabled && el.tabIndex >= 0 && el.getClientRects().length)
    const first = controls[0]
    const last = controls.at(-1)
    if (!first || event.target === surface.current || event.target === (event.shiftKey ? first : last)) {
      event.preventDefault()
      const next = event.shiftKey ? last : first
      next?.focus()
    }
  }

  return <div {...props} role="dialog" aria-modal="true" tabIndex={-1} ref={surface} onKeyDown={onKeyDown}>{children}</div>
}
