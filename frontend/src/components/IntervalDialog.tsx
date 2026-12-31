import { useEffect, useId, useRef, useState } from 'react'
import { intervalName, parseInterval, type Interval } from '../interval.ts'
import { DialogBackdrop } from './DialogBackdrop.tsx'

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
 * × closes it.
 */
export function IntervalDialog({ initialText, onApply, onClose }: Props) {
  const [text, setText] = useState(initialText)
  const understood = parseInterval(text)
  const input = useRef<HTMLInputElement>(null)
  const id = useId()

  // With the caret after what it opened with, to type on
  useEffect(() => {
    const field = input.current
    field?.focus()
    field?.setSelectionRange(field.value.length, field.value.length)
  }, [])

  return (
    <DialogBackdrop field={input}>
      <div className="interval-dialog" role="dialog" aria-modal="true" aria-label="Interval">
        <div className="dialog-titlebar" data-dialog-handle>
          <label htmlFor={`${id}-field`} className="interval-dialog-title">
            Interval
          </label>
          <button
            type="button"
            className="dialog-close"
            aria-label="Close"
            title="Close"
            tabIndex={-1}
            onClick={onClose}
          >
            ×
          </button>
        </div>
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
              if (understood.type === 'interval') onApply(understood.interval)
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
          className={`interval-dialog-understood${understood.type === 'unavailable' ? ' unavailable' : ''}`}
          aria-live="polite"
        >
          {understood.type === 'interval' && intervalName(understood.interval)}
          {understood.type === 'unavailable' && 'unavailable'}
        </div>
      </div>
    </DialogBackdrop>
  )
}
