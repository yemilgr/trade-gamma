import { useEffect, useState, type ReactNode, type RefObject } from 'react'

type Props = {
  onClose: () => void
  // The dialog's text field, if it has one: it keeps the focus, whatever in
  // the dialog is clicked
  field?: RefObject<HTMLElement | null>
  children: ReactNode
}

/**
 * What the app's dialogs sit on (`.dialog-backdrop`): a mousedown on it
 * closes the dialog, and once the dialog closes the focus goes back where it
 * was as it opened.
 */
export function DialogBackdrop({ onClose, field, children }: Props) {
  // Where the focus was before the dialog took it
  const [focused] = useState(() => document.activeElement)

  useEffect(
    () => () => {
      if (focused instanceof HTMLElement && focused.isConnected) focused.focus()
    },
    [focused],
  )

  return (
    <div
      className="dialog-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          // On mousedown, with its default stopped, so the focus put back as
          // the dialog closes stays there
          event.preventDefault()
          onClose()
        } else if (field && event.target !== field.current) {
          event.preventDefault()
        }
      }}
    >
      {children}
    </div>
  )
}
