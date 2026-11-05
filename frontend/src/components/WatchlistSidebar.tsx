import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'
import { clampSidebarWidth, dropPosition } from '../watchlist.ts'
import { formatChange, formatChangePercent, formatLast, quoteTone, type Quote } from '../quotes.ts'

type Props = {
  symbols: string[]
  // The live quotes heard of the symbols, in any order
  quotes: Quote[]
  // The ticker of the active chart, whose row is highlighted; null while none is loaded
  active: string | null
  width: number
  // A row clicked or entered: the ticker to load in the active chart
  onLoad: (symbol: string) => void
  // Adds the active chart's ticker, removes a row's
  onAdd: (symbol: string) => void
  onRemove: (symbol: string) => void
  // A row dropped at a new place: its index in the list without it
  onMove: (symbol: string, position: number) => void
  // The width the edge was dragged to, once the pointer is let go
  onWidth: (width: number) => void
}

// Pixels the pointer moves before a press on a row is a drag, not a click
const DRAG_START = 4

// A row being dragged: where it started, how far the pointer is, the gap it would drop at
type RowDrag = {
  symbol: string
  index: number
  startY: number
  dy: number
  gap: number
  moved: boolean
}

// Pixels a key press moves the sidebar's edge
const KEY_STEP = 16

function useWindowWidth(): number {
  const [width, setWidth] = useState(window.innerWidth)
  useEffect(() => {
    const onResize = () => setWidth(window.innerWidth)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  return width
}

/**
 * The watchlist (spec 23), right of the charts: the user's tickers, the
 * active chart's highlighted, as wide as its left edge is dragged to, at
 * most 40 % of the window.
 */
export function WatchlistSidebar({
  symbols,
  quotes,
  active,
  width,
  onLoad,
  onAdd,
  onRemove,
  onMove,
  onWidth,
}: Props) {
  const windowWidth = useWindowWidth()
  // The width while the edge is being dragged
  const [dragged, setDragged] = useState<number | null>(null)
  const drag = useRef<{ startX: number; startWidth: number } | null>(null)
  const shown = clampSidebarWidth(dragged ?? width, windowWidth)

  const startDrag = (event: PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { startX: event.clientX, startWidth: shown }
  }
  const moveDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return
    // Left makes it wider
    const { startX, startWidth } = drag.current
    setDragged(clampSidebarWidth(startWidth + startX - event.clientX, windowWidth))
  }
  const endDrag = () => {
    if (!drag.current) return
    drag.current = null
    if (dragged !== null) onWidth(dragged)
    setDragged(null)
  }
  const keyResize = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === 'ArrowLeft' ? KEY_STEP : event.key === 'ArrowRight' ? -KEY_STEP : 0
    if (step === 0) return
    event.preventDefault()
    onWidth(clampSidebarWidth(shown + step, windowWidth))
  }
  const rowKey = (event: KeyboardEvent<HTMLButtonElement>, symbol: string) => {
    if (event.key !== 'Delete' && event.key !== 'Backspace') return
    event.preventDefault()
    onRemove(symbol)
  }

  const bySymbol = new Map(quotes.map((quote) => [quote.symbol, quote]))

  // Row drag: the row follows the pointer, a line shows the gap it'd drop at
  const [rowDrag, setRowDrag] = useState<RowDrag | null>(null)
  const dragRef = useRef<RowDrag | null>(null)
  const list = useRef<HTMLUListElement>(null)
  const justDragged = useRef(false)
  const update = (next: RowDrag | null) => {
    dragRef.current = next
    setRowDrag(next)
  }
  const gapAt = (y: number): number => {
    const items = Array.from(list.current?.children ?? [])
    let gap = 0
    for (const item of items) {
      const box = item.getBoundingClientRect()
      if (y > box.top + box.height / 2) gap += 1
    }
    return gap
  }
  const startRow = (event: PointerEvent<HTMLButtonElement>, symbol: string, index: number) => {
    if (event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    update({
      symbol,
      index,
      startY: event.clientY,
      dy: 0,
      gap: index,
      moved: false,
    })
  }
  const moveRow = (event: PointerEvent<HTMLButtonElement>) => {
    const current = dragRef.current
    if (!current) return
    const dy = event.clientY - current.startY
    if (!current.moved && Math.abs(dy) < DRAG_START) return
    update({ ...current, dy, moved: true, gap: gapAt(event.clientY) })
  }
  const endRow = (event: PointerEvent<HTMLButtonElement>) => {
    const current = dragRef.current
    if (!current) {
      // Let go after Escape cancelled the drag: its click is still to come
      if (justDragged.current) setTimeout(() => (justDragged.current = false), 0)
      return
    }
    update(null)
    if (!current.moved) return
    // The click that follows the let-go must not load the ticker
    justDragged.current = true
    setTimeout(() => (justDragged.current = false), 0)
    if (event.type === 'pointercancel') return
    const position = dropPosition(current.index, current.gap)
    if (position !== current.index) onMove(current.symbol, position)
  }
  const dragging = rowDrag !== null
  useEffect(() => {
    if (!dragging) return
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      // The let-go that follows must not load the ticker either
      justDragged.current = true
      update(null)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [dragging])

  const canAdd = active !== null && !symbols.includes(active)

  return (
    <aside className="watchlist" aria-label="Watchlist" style={{ width: shown }}>
      <div
        className="watchlist-resize"
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize watchlist"
        aria-valuenow={shown}
        tabIndex={0}
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onKeyDown={keyResize}
      />
      <div className="watchlist-head">
        <span className="watchlist-title">Watchlist</span>
        <button
          type="button"
          className="watchlist-add"
          disabled={!canAdd}
          title={canAdd ? `Add ${active}` : 'The chart’s ticker is in the watchlist'}
          aria-label={canAdd ? `Add ${active}` : 'Add chart ticker'}
          onClick={() => active !== null && onAdd(active)}
        >
          +
        </button>
      </div>
      {symbols.length === 0 ? (
        <p className="watchlist-empty">No tickers yet</p>
      ) : (
        <>
        <div className="watchlist-columns" aria-hidden="true">
          <span>Symbol</span>
          <span>Last</span>
          <span>Chg</span>
          <span>Chg%</span>
        </div>
        <ul className="watchlist-rows" ref={list}>
          {symbols.map((symbol, index) => (
            <li
              key={symbol}
              className={
                rowDrag?.moved &&
                rowDrag.gap === index &&
                rowDrag.gap !== rowDrag.index &&
                rowDrag.gap !== rowDrag.index + 1
                  ? 'watchlist-drop-before'
                  : rowDrag?.moved &&
                      index === symbols.length - 1 &&
                      rowDrag.gap === symbols.length &&
                      rowDrag.index !== index
                    ? 'watchlist-drop-after'
                    : undefined
              }
              style={
                rowDrag?.moved && rowDrag.symbol === symbol
                  ? {
                      transform: `translateY(${rowDrag.dy}px)`,
                      zIndex: 1,
                      position: 'relative',
                    }
                  : undefined
              }
            >
              <button
                type="button"
                className={`watchlist-row${symbol === active ? ' watchlist-row-active' : ''}${rowDrag?.moved && rowDrag.symbol === symbol ? ' watchlist-row-dragging' : ''}`}
                aria-current={symbol === active ? 'true' : undefined}
                onClick={() => {
                  if (!justDragged.current) onLoad(symbol)
                }}
                onPointerDown={(event) => startRow(event, symbol, index)}
                onPointerMove={moveRow}
                onPointerUp={endRow}
                onPointerCancel={endRow}
                onKeyDown={(event) => rowKey(event, symbol)}
              >
                <span className="watchlist-symbol">{symbol}</span>
                {(() => {
                  const quote = bySymbol.get(symbol) ?? { symbol, last: null, prev_close: null, subscribed: true }
                  const tone = `watchlist-${quoteTone(quote)}`
                  return (
                    <>
                      <span className="watchlist-num">{formatLast(quote)}</span>
                      <span className={`watchlist-num ${tone}`}>{formatChange(quote)}</span>
                      <span className={`watchlist-num ${tone}`}>{formatChangePercent(quote)}</span>
                    </>
                  )
                })()}
              </button>
            </li>
          ))}
        </ul>
        </>
      )}
    </aside>
  )
}
