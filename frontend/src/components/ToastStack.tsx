import { useEffect, useState } from 'react'
import { rejectionText, type OrderRejectedMessage } from '../orderNotices.ts'
import { shownToasts, type ToastPrefs } from '../toasts.ts'

type Props = {
  rejections: OrderRejectedMessage[]
  prefs: ToastPrefs
  onDismiss: (rejection: OrderRejectedMessage) => void
}

/**
 * IB's rejections of our orders as popups in a corner of the window: the
 * newest nearest it, each leaving after `prefs.seconds` (never with 0), a
 * hover or the focus inside it holding it on screen, and its Dismiss button.
 */
export function ToastStack({ rejections, prefs, onDismiss }: Props) {
  const shown = shownToasts(rejections)
  if (shown.length === 0) return null
  return (
    <div className="toast-stack" data-place={prefs.place}>
      {shown.map((rejection) => (
        <Toast
          key={rejection.order_id + ':' + rejection.code}
          rejection={rejection}
          seconds={prefs.seconds}
          onDismiss={onDismiss}
        />
      ))}
    </div>
  )
}

function Toast({
  rejection,
  seconds,
  onDismiss,
}: {
  rejection: OrderRejectedMessage
  seconds: number
  onDismiss: (rejection: OrderRejectedMessage) => void
}) {
  const [held, setHeld] = useState(false)
  useEffect(() => {
    if (seconds === 0 || held) return
    const timer = setTimeout(() => onDismiss(rejection), seconds * 1000)
    return () => clearTimeout(timer)
  }, [seconds, held, rejection, onDismiss])
  return (
    <div
      className="toast"
      role="alert"
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      <span className="toast-text">{rejectionText(rejection)}</span>
      <button type="button" aria-label="Dismiss" title="Dismiss" onClick={() => onDismiss(rejection)}>
        ×
      </button>
    </div>
  )
}
