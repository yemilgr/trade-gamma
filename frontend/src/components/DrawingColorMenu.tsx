import { useRef } from 'react'
import { PALETTE } from '../drawingPalette.ts'
import { useDismiss } from './useDismiss.ts'

/**
 * The colors a drawing can be given, at the point of the pane it was right
 * clicked (CSS pixels): the palette's swatches and the theme's own. Picking
 * one, a click outside or Escape closes it.
 */
export function DrawingColorMenu({
  x,
  y,
  current,
  onPick,
  onClose,
}: {
  x: number
  y: number
  current: string | undefined
  onPick: (color: string | undefined) => void
  onClose: () => void
}) {
  const root = useRef<HTMLDivElement>(null)
  useDismiss(true, root, onClose)
  return (
    <div
      ref={root}
      className="drawing-color-menu"
      role="dialog"
      aria-label="Drawing color"
      style={{ left: x, top: y }}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div className="drawing-color-grid">
        {PALETTE.map((entry) => (
          <button
            key={entry.id}
            type="button"
            className="drawing-color-swatch"
            style={{ background: entry.hex }}
            aria-label={entry.label}
            aria-pressed={current === entry.id}
            title={entry.label}
            onClick={() => onPick(entry.id)}
          />
        ))}
      </div>
      <button type="button" className="drawing-color-default" onClick={() => onPick(undefined)}>
        Default
      </button>
    </div>
  )
}
