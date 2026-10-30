import { useEffect, useRef } from 'react'
import { DialogBackdrop } from './DialogBackdrop.tsx'

type Props = {
  // The question asked, as the dialog's title
  question: string
  // What the button that goes ahead says
  confirm: string
  onConfirm: () => void
  onCancel: () => void
}

/**
 * A question to go ahead with something that can't be undone, or not.
 * Cancel, Escape or a click outside cancel it; the focus starts on Cancel,
 * so Enter alone doesn't go ahead, and goes back where it was once it closes.
 */
export function ConfirmDialog({ question, confirm, onConfirm, onCancel }: Props) {
  const cancel = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    cancel.current?.focus()
  }, [])

  return (
    <DialogBackdrop onClose={onCancel}>
      <div
        className="confirm-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-question"
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            onCancel()
          }
        }}
      >
        <h2 id="confirm-question">{question}</h2>
        <div className="confirm-actions">
          <button ref={cancel} type="button" className="confirm-cancel" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="confirm-go" onClick={onConfirm}>
            {confirm}
          </button>
        </div>
      </div>
    </DialogBackdrop>
  )
}
