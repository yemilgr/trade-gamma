import { useEffect, useId, useRef, useState } from 'react'
import { intervalName, parseInterval, type Interval } from '../interval.ts'

type Props = {
  // What's typed as it opens: the digit that opened it
  initialText: string
  onApply: (interval: Interval) => void
  onClose: () => void
}

/**
 * The interval dialog: a field for the interval and, under it, what it
 * understands of what's typed. Enter applies it, if it's one; nothing is
 * applied on its own, so a 1 on its way to 15 loads nothing. Escape or a
 * click outside closes it.
 */
export function IntervalDialog({ initialText, onApply, onClose }: Props) {
  const [text, setText] = useState(initialText)
  const understood = parseInterval(text)
  // Focus goes back where it was once the dialog closes
  const [focused] = useState(() => document.activeElement)
  const input = useRef<HTMLInputElement>(null)
  const id = useId()

  // With the caret after what it opened with, to type on
  useEffect(() => {
    const field = input.current
    field?.focus()
    field?.setSelectionRange(field.value.length, field.value.length)
    return () => {
      if (focused instanceof HTMLElement && focused.isConnected) focused.focus()
    }
  }, [focused])

  return (
    <div
      className="dialog-backdrop"
      // On mousedown, with its default stopped, so the focus put back as the
      // dialog closes stays there
      onMouseDown={(event) => {
        if (event.target !== event.currentTarget) return
        event.preventDefault()
        onClose()
      }}
    >
      <div
        className="interval-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Intervalo"
        // The field keeps the focus, whatever in the dialog is clicked
        onMouseDown={(event) => {
          if (event.target !== input.current) event.preventDefault()
        }}
      >
        <label htmlFor={`${id}-field`} className="interval-dialog-title">
          Intervalo
        </label>
        <input
          ref={input}
          id={`${id}-field`}
          aria-describedby={`${id}-understood`}
          value={text}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              if (understood !== null && understood !== 'unavailable') onApply(understood)
            } else if (event.key === 'Escape') {
              event.preventDefault()
              onClose()
            } else if (event.key === 'Tab') {
              // The field is all there is to focus: Tab doesn't leave it
              event.preventDefault()
            }
          }}
        />
        <div
          id={`${id}-understood`}
          className={`interval-dialog-understood${understood === 'unavailable' ? ' unavailable' : ''}`}
          aria-live="polite"
        >
          {understood === 'unavailable' ? 'no disponible' : understood && intervalName(understood)}
        </div>
      </div>
    </div>
  )
}
