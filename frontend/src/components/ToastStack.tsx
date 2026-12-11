import { useEffect, useState } from 'react'
import { shownToasts, type Toast as ToastItem, type ToastPrefs } from '../toasts.ts'

type Props = {
  toasts: ToastItem[]
  prefs: ToastPrefs
  onDismiss: (key: string) => void
}

/**
 * IB's rejections of our orders, the fills of the account and the alerts as popups in a corner of the
 * window: the newest nearest it, each leaving after `prefs.seconds` (never with 0), a
 * hover or the focus inside it holding it on screen, and its Dismiss button.
 */
export function ToastStack({ toasts, prefs, onDismiss }: Props) {
  const shown = shownToasts(toasts)
  if (shown.length === 0) return null
  return (
    <div className="toast-stack" data-place={prefs.place} data-size={prefs.size} data-style={prefs.style}>
      {shown.map((toast) => (
        <Toast
          key={toast.key}
          toast={toast}
          seconds={prefs.seconds}
          onDismiss={onDismiss}
        />
      ))}
    </div>
  )
}

function Toast({
  toast,
  seconds,
  onDismiss,
}: {
  toast: ToastItem
  seconds: number
  onDismiss: (key: string) => void
}) {
  const [held, setHeld] = useState(false)
  useEffect(() => {
    if (seconds === 0 || held) return
    const timer = setTimeout(() => onDismiss(toast.key), seconds * 1000)
    return () => clearTimeout(timer)
  }, [seconds, held, toast.key, onDismiss])
  return (
    <div
      className={`toast toast-${toast.kind}`}
      role={toast.kind === 'error' ? 'alert' : 'status'}
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      <span className="toast-text">{toast.text}</span>
      <button type="button" aria-label="Dismiss" title="Dismiss" onClick={() => onDismiss(toast.key)}>
        ×
      </button>
    </div>
  )
}
