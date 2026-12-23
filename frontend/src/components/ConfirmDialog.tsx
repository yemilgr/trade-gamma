import { useEffect, useRef, type ReactNode } from 'react'
import { ContractText } from './ContractText.tsx'
import { DialogBackdrop } from './DialogBackdrop.tsx'

type Props = {
  // The question asked, as the dialog's title
  question: string
  // What the button that goes ahead says
  confirm: string
  // Shown under the question (the order's mode, a refusal)
  detail?: ReactNode
  // Keeps the confirm button from going ahead twice
  busy?: boolean
  onConfirm: () => void
  onCancel: () => void
}

/**
 * A question to go ahead with something that can't be undone, or not.
 * Cancel, Escape or a click outside cancel it; the focus starts on the button
 * that goes ahead (once it's enabled), so Enter accepts, and goes back where
 * it was once it closes.
 */
export function ConfirmDialog({ question, confirm, detail, busy, onConfirm, onCancel }: Props) {
  const go = useRef<HTMLButtonElement>(null)

  // A disabled button can't take the focus, so it's taken when it's enabled;
  // not from a field of the detail the user is already in
  useEffect(() => {
    if (busy) return
    const active = document.activeElement
    if (active instanceof HTMLElement && active.closest('.confirm-dialog') && active.matches('input, textarea, select')) return
    go.current?.focus()
  }, [busy])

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
        <h2 id="confirm-question" data-dialog-handle>
          <ContractText text={question} />
        </h2>
        {detail}
        <div className="confirm-actions">
          <button type="button" className="confirm-cancel" onClick={onCancel}>
            Cancel
          </button>
          <button ref={go} type="button" className="confirm-go" disabled={busy} onClick={onConfirm}>
            {confirm}
          </button>
        </div>
      </div>
    </DialogBackdrop>
  )
}
