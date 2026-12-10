import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'
import { isOwnChartClick } from '../shortcut.ts'
import {
  clampSidebarWidth,
  dropPosition,
  MAX_WATCHLIST,
  moveSelection,
  selectionAfterRemoval,
} from '../watchlist.ts'
import {
  formatChange,
  formatChangePercent,
  formatLast,
  quoteNotice,
  quoteTitle,
  quoteTone,
  type Quote,
} from '../quotes.ts'

type Props = {
  symbols: string[]
  // The live quotes heard of the symbols, in any order
  quotes: Quote[]
  // Whether the quotes are the last ones heard: IB or the backend is down
  stale: boolean
  // The ticker of the active chart, whose row is highlighted; null while none is loaded
  active: string | null
  width: number
  // A row clicked or entered: the ticker to load in the active chart, or with
  // ownChart (⌘+click) in its own
  onLoad: (symbol: string, ownChart: boolean) => void
  // The "+" clicked: the launcher opens to choose a ticker to add
  onAdd: () => void
  // Why the last add was refused, in the backend's words, else null
  notice: string | null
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
  stale,
  active,
  width,
  onLoad,
  onAdd,
  notice,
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
  // Focus is the selection: the arrow keys move it between rows, and after
  // a removal the neighbour takes it
  const focusRow = (symbol: string | null) => {
    if (symbol === null) return
    const buttons = list.current?.querySelectorAll<HTMLButtonElement>('button[data-symbol]')
    Array.from(buttons ?? [])
      .find((button) => button.dataset.symbol === symbol)
      ?.focus()
  }
  const rowKey = (event: KeyboardEvent<HTMLButtonElement>, symbol: string) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      focusRow(moveSelection(symbols, symbol, event.key === 'ArrowDown' ? 1 : -1))
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault()
      const next = selectionAfterRemoval(symbols, symbol)
      onRemove(symbol)
      // Once the row is gone from the DOM
      setTimeout(() => focusRow(next), 0)
    }
  }

  const full = symbols.length >= MAX_WATCHLIST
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
    // A new press: the click of an earlier drag, if it never came, is over
    justDragged.current = false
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
    // After Escape cancelled the drag, its click is still to come, and
    // justDragged waits for it
    if (!current) return
    update(null)
    if (!current.moved) return
    // The click that follows the let-go must not load the ticker
    justDragged.current = true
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
          disabled={full}
          title={full ? 'Watchlist full' : 'Add a ticker'}
          aria-label="Add a ticker"
          onClick={onAdd}
        >
          +
        </button>
      </div>
      {quoteNotice(stale) && (
        <p className="watchlist-notice" role="status">
          {quoteNotice(stale)}
        </p>
      )}
      {(full || notice) && (
        <p className="watchlist-notice" role="status">
          {full ? 'Watchlist full' : notice}
        </p>
      )}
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
        <ul className={`watchlist-rows${stale ? ' watchlist-stale' : ''}`} ref={list}>
          {symbols.map((symbol, index) => (
            <li
              key={symbol}
              className={
                'watchlist-item' +
                (rowDrag?.moved &&
                rowDrag.gap === index &&
                rowDrag.gap !== rowDrag.index &&
                rowDrag.gap !== rowDrag.index + 1
                  ? ' watchlist-drop-before'
                  : rowDrag?.moved &&
                      index === symbols.length - 1 &&
                      rowDrag.gap === symbols.length &&
                      rowDrag.index !== index
                    ? ' watchlist-drop-after'
                    : '')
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
                data-symbol={symbol}
               aria-current={symbol === active ? 'true' : undefined}
                onClick={(event) => {
                  // The click ending a drag only drops the row
                  if (justDragged.current) justDragged.current = false
                  else onLoad(symbol, isOwnChartClick(event))
                }}
                onPointerDown={(event) => startRow(event, symbol, index)}
                onPointerMove={moveRow}
                onPointerUp={endRow}
                onPointerCancel={endRow}
                onKeyDown={(event) => {
                  justDragged.current = false
                  rowKey(event, symbol)
                }}
              >
                <span className="watchlist-symbol">{symbol}</span>
                {(() => {
                  const quote = bySymbol.get(symbol) ?? { symbol, last: null, prev_close: null, subscribed: true }
                  const tone = `watchlist-${quoteTone(quote)}`
                  return (
                    <>
                      <span className="watchlist-num" title={quoteTitle(quote)}>
                        {formatLast(quote)}
                      </span>
                      <span className={`watchlist-num ${tone}`} title={quoteTitle(quote)}>
                        {formatChange(quote)}
                      </span>
                      <span className={`watchlist-num ${tone}`} title={quoteTitle(quote)}>
                        {formatChangePercent(quote)}
                      </span>
                    </>
                  )
                })()}
              </button>
              <button
                type="button"
                className="watchlist-remove"
                aria-label={`Remove ${symbol}`}
                title={`Remove ${symbol}`}
                onClick={() => onRemove(symbol)}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
        </>
      )}
    </aside>
  )
}
