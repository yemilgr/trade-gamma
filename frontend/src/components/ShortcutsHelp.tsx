import { useEffect, useRef } from 'react'
import { SHORTCUTS } from '../shortcut.ts'
import { DialogBackdrop } from './DialogBackdrop.tsx'

type Props = {
  onClose: () => void
}

/**
 * The shortcuts' help: what each one does and its keys. Escape or a click
 * outside closes it, as its own shortcut does (in App).
 */
export function ShortcutsHelp({ onClose }: Props) {
  const panel = useRef<HTMLDivElement>(null)

  useEffect(() => {
    panel.current?.focus()
  }, [])

  return (
    <DialogBackdrop onClose={onClose}>
      <div
        ref={panel}
        className="shortcuts"
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-title"
        tabIndex={-1}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            onClose()
          }
        }}
      >
        <h2 id="shortcuts-title" data-dialog-handle>Keyboard shortcuts</h2>
        <dl className="shortcuts-list">
          {SHORTCUTS.map((shortcut) => (
            <div key={shortcut.description} className="shortcuts-row">
              <dt>{shortcut.description}</dt>
              <dd>
                <kbd>{shortcut.hint}</kbd>
              </dd>
            </div>
          ))}
        </dl>
        <div className="launcher-foot" data-dialog-handle>
          <span>
            <kbd>Esc</kbd> close
          </span>
        </div>
      </div>
    </DialogBackdrop>
  )
}
