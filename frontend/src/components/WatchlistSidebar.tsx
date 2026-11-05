import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'
import { clampSidebarWidth } from '../watchlist.ts'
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
export function WatchlistSidebar({ symbols, quotes, active, width, onLoad, onAdd, onRemove, onWidth }: Props) {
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
        <ul className="watchlist-rows">
          <li className="watchlist-columns" aria-hidden="true">
            <span>Symbol</span>
            <span>Last</span>
            <span>Chg</span>
            <span>Chg%</span>
          </li>
          {symbols.map((symbol) => (
            <li key={symbol}>
              <button
                type="button"
                className={`watchlist-row${symbol === active ? ' watchlist-row-active' : ''}`}
                aria-current={symbol === active ? 'true' : undefined}
                onClick={() => onLoad(symbol)}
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
      )}
    </aside>
  )
}
