import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'
import { clampSidebarWidth, MAX_WATCHLIST, moveSelection, selectionAfterRemoval } from '../watchlist.ts'

type Props = {
  symbols: string[]
  // The ticker of the active chart, whose row is highlighted; null while none is loaded
  active: string | null
  width: number
  // A row clicked or entered: the ticker to load in the active chart
  onLoad: (symbol: string) => void
  // The "+" clicked: the launcher opens to choose a ticker to add
  onAdd: () => void
  // Why the last add was refused, in the backend's words, else null
  notice: string | null
  onRemove: (symbol: string) => void
  // The width the edge was dragged to, once the pointer is let go
  onWidth: (width: number) => void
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
export function WatchlistSidebar({ symbols, active, width, onLoad, onAdd, notice, onRemove, onWidth }: Props) {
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
  const rows = useRef<HTMLUListElement>(null)
  const focusRow = (symbol: string | null) => {
    if (symbol === null) return
    const buttons = rows.current?.querySelectorAll<HTMLButtonElement>('button[data-symbol]')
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
      {(full || notice) && (
        <p className="watchlist-notice" role="status">
          {full ? 'Watchlist full' : notice}
        </p>
      )}
      {symbols.length === 0 ? (
        <p className="watchlist-empty">No tickers yet</p>
      ) : (
        <ul className="watchlist-rows" ref={rows}>
          {symbols.map((symbol) => (
            <li key={symbol} className="watchlist-item">
              <button
                type="button"
                className={`watchlist-row${symbol === active ? ' watchlist-row-active' : ''}`}
                data-symbol={symbol}
                aria-current={symbol === active ? 'true' : undefined}
                onClick={() => onLoad(symbol)}
                onKeyDown={(event) => rowKey(event, symbol)}
              >
                {symbol}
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
      )}
    </aside>
  )
}
