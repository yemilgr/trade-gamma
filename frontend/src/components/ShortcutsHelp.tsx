import { useEffect, useRef, useState } from 'react'
import { SHORTCUTS } from '../shortcut.ts'

type Props = {
  onClose: () => void
}

/**
 * The shortcuts' help: what each one does and its keys. Escape or a click
 * outside closes it, as its own shortcut does (in App).
 */
export function ShortcutsHelp({ onClose }: Props) {
  // Focus goes back where it was once the help closes
  const [focused] = useState(() => document.activeElement)
  const panel = useRef<HTMLDivElement>(null)

  useEffect(() => {
    panel.current?.focus()
    return () => {
      if (focused instanceof HTMLElement && focused.isConnected) focused.focus()
    }
  }, [focused])

  return (
    <div
      className="dialog-backdrop"
      // On mousedown, with its default stopped, so the focus put back as the
      // help closes stays there
      onMouseDown={(event) => {
        if (event.target !== event.currentTarget) return
        event.preventDefault()
        onClose()
      }}
    >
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
        <h2 id="shortcuts-title">Atajos de teclado</h2>
        <dl className="shortcuts-list">
          {SHORTCUTS.map((shortcut) => (
            <div key={shortcut.keys} className="shortcuts-row">
              <dt>{shortcut.description}</dt>
              <dd>
                <kbd>{shortcut.hint}</kbd>
              </dd>
            </div>
          ))}
        </dl>
        <div className="launcher-foot">
          <span>
            <kbd>Esc</kbd> cerrar
          </span>
        </div>
      </div>
    </div>
  )
}
