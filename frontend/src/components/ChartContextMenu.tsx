import { useCallback, useEffect, useRef } from 'react'
import { menuPosition } from '../chartContextMenu.ts'
import { RESET_VIEW } from '../shortcut.ts'
import { useDismiss } from './useDismiss.ts'

type Props = {
  // Where it was opened, on the chart's pane, and the pane's size
  at: { x: number; y: number }
  pane: { width: number; height: number }
  // Whether the ticker has drawings to remove
  hasDrawings: boolean
  // What can be drawn at the price clicked, to the tick; null where nothing can
  here: { price: number; onLine: () => void; onPosition: ((kind: 'long' | 'short') => void) | null } | null
  onResetView: () => void
  onRemoveAll: () => void
  // Adds a chart to the layout; null with no room
  onAddChart: (() => void) | null
  // Closes the chart; null for the only one
  onCloseChart: (() => void) | null
  onClose: () => void
}

/** The menu a right click on the chart opens: draw a line or a position at the price, reset its view, remove all of the ticker's drawings, add a chart, close it. */
export function ChartContextMenu({ at, pane, hasDrawings, here, onResetView, onRemoveAll, onAddChart, onCloseChart, onClose }: Props) {
  const root = useRef<HTMLDivElement>(null)
  const { left, top } = menuPosition(at, pane)
  const close = useCallback(() => onClose(), [onClose])

  useDismiss(true, root, close)
  // A wheel or a resize leaves it behind
  useEffect(() => {
    window.addEventListener('wheel', close, { passive: true })
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('wheel', close)
      window.removeEventListener('resize', close)
    }
  }, [close])

  return (
    <div
      ref={root}
      className="chart-context-menu"
      role="menu"
      aria-label="Chart"
      style={{ left, top }}
      onContextMenu={(event) => event.preventDefault()}
    >
      {here && (
        <>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onClose()
              here.onLine()
            }}
          >
            <span>Add line at {here.price.toFixed(2)}</span>
          </button>
          {here.onPosition &&
            (['long', 'short'] as const).map((kind) => (
              <button
                key={kind}
                type="button"
                role="menuitem"
                onClick={() => {
                  onClose()
                  here.onPosition?.(kind)
                }}
              >
                <span>Draw {kind} position here</span>
              </button>
            ))}
          <hr />
        </>
      )}
      <button
        type="button"
        role="menuitem"
        autoFocus
        onClick={() => {
          onClose()
          onResetView()
        }}
      >
        <span>Reset chart view</span>
        <kbd>{RESET_VIEW.hint}</kbd>
      </button>
      <button
        type="button"
        role="menuitem"
        disabled={!hasDrawings}
        onClick={() => {
          onClose()
          onRemoveAll()
        }}
      >
        <span>Remove all drawings</span>
      </button>
      <button
        type="button"
        role="menuitem"
        disabled={onAddChart === null}
        onClick={() => {
          onClose()
          onAddChart?.()
        }}
      >
        <span>New chart</span>
      </button>
      <button
        type="button"
        role="menuitem"
        disabled={onCloseChart === null}
        onClick={() => {
          onClose()
          onCloseChart?.()
        }}
      >
        <span>Close chart</span>
      </button>
    </div>
  )
}
