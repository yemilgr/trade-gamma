import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from 'react'
import {
  DIVIDER,
  chartRects,
  dividers,
  equalize,
  moveDivider,
  nextActive,
  splitSizes,
  type Divider,
  type Layout,
  type Rect,
  type Sizes,
} from '../layout.ts'
import { chartStep, isMaximizeClick, NEXT_CHART } from '../shortcut.ts'

type Props = {
  layout: Layout
  // Each place's chart key, by its index: a chart that moves to another place stays
  keys: readonly number[]
  // Whether the active chart takes the whole area, the others hidden but
  // kept, still hearing their data
  maximized: boolean
  // Each chart's name, by its index: "Chart 2: QQQ 5m"
  labels: string[]
  // A press on a chart, before the chart hears it, or Tab from one
  onActivate: (index: number) => void
  // ⌥+click on a chart: it is maximized, or the layout restored
  onToggleMaximize: (index: number) => void
  // The sizes once a divider is let go of, or double-clicked
  onSizes: (sizes: Sizes) => void
  // The chart at an index
  children: (index: number) => ReactNode
}

// The whole area, the maximized chart's
const WHOLE: Rect = { x: 0, y: 0, width: 1, height: 1 }

// How near a rect's edge must be to the area's to be on it, as a fraction
const EDGE = 1e-6

// A divider being dragged: the sizes of its split when it began, where the
// pointer was then along its direction, the split's length in pixels, and
// the sizes it's been dragged to, if it has moved
type Drag = { divider: Divider; start: number[]; from: number; extent: number; sizes: Sizes | null }

// A chart's place: its rect as a percentage of the area, half a divider in
// from each edge that's another chart's
function cellStyle({ x, y, width, height }: Rect): CSSProperties {
  const left = x > EDGE ? DIVIDER / 2 : 0
  const top = y > EDGE ? DIVIDER / 2 : 0
  const right = x + width < 1 - EDGE ? DIVIDER / 2 : 0
  const bottom = y + height < 1 - EDGE ? DIVIDER / 2 : 0
  return {
    left: `calc(${x * 100}% + ${left}px)`,
    top: `calc(${y * 100}% + ${top}px)`,
    width: `calc(${width * 100}% - ${left + right}px)`,
    height: `calc(${height * 100}% - ${top + bottom}px)`,
  }
}

// Which divider it is: its split's path and the child before it
const dividerKey = ({ path, index }: Divider) => `${path.join('.')}:${index}`

// A divider's place: its line, a divider thick, along the room between two charts
function dividerStyle({ direction, x, y, length }: Divider): CSSProperties {
  return direction === 'row'
    ? { left: `calc(${x * 100}% - ${DIVIDER / 2}px)`, top: `${y * 100}%`, width: DIVIDER, height: `${length * 100}%` }
    : { left: `${x * 100}%`, top: `calc(${y * 100}% - ${DIVIDER / 2}px)`, width: `${length * 100}%`, height: DIVIDER }
}

/**
 * The layout's charts, each where its tree puts it, at its sizes, with a
 * divider between the children of each split: dragged, it resizes them as
 * it goes (no chart under its least), kept once let go of; a double click
 * shares them out equally. The charts are siblings,  * so one that stays in another layout isn't made again: they're keyed by
 * keys, which follow a chart when one before it is closed. The active one,
 * with more than one shown, is outlined; maximized, it alone is shown.
 * ⌥+click on a chart maximizes it or restores the layout. With the focus on a chart, Tab (maximized too) activates the next one (Shift+Tab the one
 * before), and the focus follows the active chart wherever it goes.
 */
export function LayoutGrid({ layout, keys, maximized, labels, onActivate, onToggleMaximize, onSizes, children }: Props) {
  const root = useRef<HTMLDivElement>(null)
  const cells = useRef<(HTMLDivElement | null)[]>([])
  const drag = useRef<Drag | null>(null)
  // The sizes while a divider is dragged, before they're kept, and that divider
  const [preview, setPreview] = useState<{ sizes: Sizes; divider: Divider } | null>(null)
  const sizes = preview?.sizes ?? layout.sizes
  const rects = chartRects(layout.kind, sizes, 1, 1)
  const several = rects.length > 1 && !maximized
  const lines = maximized ? [] : dividers(layout.kind, sizes)

  // The focus on a chart, another one active (Tab, ⌥1–⌥6): to it
  useEffect(() => {
    const focused = document.activeElement
    const active = cells.current[layout.active]
    if (active && focused !== active && cells.current.some((cell) => cell === focused)) {
      active.focus({ preventScroll: true })
    }
  }, [layout.active, maximized])

  // Maximized, the active chart over the whole area and the others hidden,
  // still mounted
  const shownStyle = (index: number, rect: Rect): CSSProperties => {
    if (!maximized) return cellStyle(rect)
    return index === layout.active ? cellStyle(WHOLE) : { ...cellStyle(rect), display: 'none' }
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // From the chart itself, not a button in its legend; with one shown,
    // Tab is the browser's
    if (!NEXT_CHART.matches(event.nativeEvent) || event.target !== event.currentTarget || rects.length < 2) return
    event.preventDefault()
    onActivate(nextActive(layout, chartStep(event.nativeEvent)).active)
  }

  const swallowMaximizeClick = (event: MouseEvent<HTMLDivElement>) => {
    if (isMaximizeClick(event) && rects.length > 1) event.stopPropagation()
  }

  const along = (divider: Divider, event: PointerEvent) =>
    divider.direction === 'row' ? event.clientX : event.clientY

  const onPointerDown = (divider: Divider, event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !root.current) return
    event.preventDefault()
    const box = root.current.getBoundingClientRect()
    drag.current = {
      divider,
      start: splitSizes(layout.kind, layout.sizes, divider.path),
      from: along(divider, event),
      extent: divider.span * (divider.direction === 'row' ? box.width : box.height),
      sizes: null,
    }
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  const onPointerMove = (event: PointerEvent) => {
    const current = drag.current
    if (!current) return
    const { divider, start, from, extent } = current
    const delta = along(divider, event) - from
    if (delta === 0 && current.sizes === null) return
    // Kept as they go, so the last ones are those let go of, rendered or not
    current.sizes = moveDivider(layout, divider.path, divider.index, start, delta, extent).sizes
    setPreview({ sizes: current.sizes, divider })
  }
  const onPointerUp = () => {
    const current = drag.current
    if (!current) return
    drag.current = null
    if (current.sizes) onSizes(current.sizes)
    setPreview(null)
  }

  return (
    <div
      ref={root}
      className={
        preview ? `layout-grid layout-grid-dragging-${preview.divider.direction}` : 'layout-grid'
      }
    >
      {rects.map((rect, index) => (
        <div
          key={keys[index]}
          className={
            several && index === layout.active ? 'layout-cell layout-cell-active' : 'layout-cell'
          }
          ref={(cell) => {
            cells.current[index] = cell
          }}
          style={shownStyle(index, rect)}
          tabIndex={0}
          aria-label={labels[index]}
          onKeyDown={onKeyDown}
          // The chart (Lightweight Charts hears mousedown) must not act on ⌥+click
          onMouseDownCapture={swallowMaximizeClick}
          onClickCapture={swallowMaximizeClick}
          onPointerDownCapture={(event) => {
            if (isMaximizeClick(event) && rects.length > 1) {
              event.preventDefault()
              onActivate(index)
              onToggleMaximize(index)
              event.currentTarget.focus({ preventScroll: true })
              return
            }
            // Before the chart hears it, which it still does
            onActivate(index)
            event.currentTarget.focus({ preventScroll: true })
          }}
        >
          {children(index)}
        </div>
      ))}
      {lines.map((divider) => {
        const key = dividerKey(divider)
        const dragged = preview !== null && dividerKey(preview.divider) === key
        return (
          <div
            key={key}
            className={`layout-divider layout-divider-${divider.direction}${dragged ? ' layout-divider-dragged' : ''}`}
            style={dividerStyle(divider)}
            role="separator"
            aria-orientation={divider.direction === 'row' ? 'vertical' : 'horizontal'}
            title="Drag to resize · double-click to share out equally"
            onPointerDown={(event) => onPointerDown(divider, event)}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onDoubleClick={() => onSizes(equalize(layout, divider.path).sizes)}
          />
        )
      })}
    </div>
  )
}
