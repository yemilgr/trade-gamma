import { useEffect, useId, useRef, useState } from 'react'
import { ApiError, fetchSearch, reasonOf } from '../api.ts'
import {
  initialSelection,
  move,
  rows,
  typedTicker,
  type Row,
  type SearchState,
  type Ticker,
} from '../launcher.ts'
import type { SearchMatch } from '../types.ts'
import { TickerIcon } from './TickerIcon.tsx'

// IB is asked once typing stops for this long
const SEARCH_DELAY_MS = 250

// The same objects each render, so the selection can tell when they change
const IDLE: SearchState = { state: 'idle' }
const PENDING: SearchState = { state: 'pending' }

// The answer to a search: for what was typed when it was asked
type Answer = { query: string; search: SearchState }

function failureOf(error: unknown): SearchState {
  // The backend's 503: IB is down, or didn't answer the search
  const reason =
    error instanceof ApiError && error.status === 503
      ? 'sin búsqueda: IB desconectado o sin respuesta'
      : `no se pudo buscar en IB (${reasonOf(error)})`
  return { state: 'failed', reason }
}

// A match as a row shows it: a name or exchange IB left blank is none
function tickerOf(match: SearchMatch): Ticker {
  return { ...match, name: match.name || null, exchange: match.exchange || null }
}

type Props = {
  // What's typed as it opens: the key that opened it, or nothing
  initialQuery: string
  // The recent tickers, the last loaded first
  recents: Ticker[]
  onLoad: (ticker: Ticker) => void
  onClose: () => void
}

// What a row loads, if it's not a heading or a notice
function loadedBy(row: Row): Ticker | null {
  if (row.type === 'ticker') return row.ticker
  if (row.type === 'typed') return typedTicker(row.symbol)
  return null
}

// Beside the name: an index is one, else its primary exchange if known
function labelOf(ticker: Ticker): string | null {
  return ticker.kind === 'index' ? 'índice' : ticker.exchange
}

/**
 * The ticker launcher: a search field over the recent tickers that match
 * what's typed, what IB finds for it, and what's typed, to load as it is.
 * Up and down choose, Enter or a click loads, Escape or a click outside
 * closes.
 */
export function TickerLauncher({ initialQuery, recents, onLoad, onClose }: Props) {
  const [query, setQuery] = useState(initialQuery)
  // IB's answer for what's typed, if it's the last one to come; an answer
  // for what was typed before is never shown
  const [answer, setAnswer] = useState<Answer | null>(null)
  const asked = query.trim()
  const search = !asked ? IDLE : answer?.query === asked ? answer.search : PENDING
  const shown = rows(query, recents, search)
  // The row moved to with the arrows or the pointer, among the rows it was
  // moved among: once what's typed, the recent tickers (a ticker's candles
  // can load with the launcher open) or IB's answer change, the selection
  // is the initial one again
  const [moved, setMoved] = useState<{
    query: string
    recents: Ticker[]
    search: SearchState
    index: number
  } | null>(null)
  const selected =
    moved && moved.query === query && moved.recents === recents && moved.search === search
      ? moved.index
      : initialSelection(query, shown)
  const select = (index: number) => setMoved({ query, recents, search, index })
  // Focus goes back where it was once the launcher closes
  const [focused] = useState(() => document.activeElement)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const id = useId()

  // With the caret after what it opened with, to type on
  useEffect(() => {
    const field = input.current
    field?.focus()
    field?.setSelectionRange(field.value.length, field.value.length)
    return () => {
      if (focused instanceof HTMLElement && focused.isConnected) focused.focus()
    }
  }, [focused])

  // IB is asked once typing stops
  useEffect(() => {
    if (!asked) return
    let current = true
    const timer = setTimeout(() => {
      fetchSearch(asked).then(
        (matches) => {
          if (current) {
            setAnswer({ query: asked, search: { state: 'done', matches: matches.map(tickerOf) } })
          }
        },
        (failure: unknown) => {
          if (current) setAnswer({ query: asked, search: failureOf(failure) })
        },
      )
    }, SEARCH_DELAY_MS)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [asked])

  // The row selected stays in view as it moves
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [selected])

  const load = (index: number | null) => {
    const ticker = index === null ? null : loadedBy(shown[index])
    if (ticker) onLoad(ticker)
  }

  return (
    <div
      className="dialog-backdrop"
      // On mousedown, with its default stopped, so the focus put back as the
      // launcher closes stays there
      onMouseDown={(event) => {
        if (event.target !== event.currentTarget) return
        event.preventDefault()
        onClose()
      }}
    >
      <div
        className="launcher"
        role="dialog"
        aria-modal="true"
        aria-label="Cambiar de ticker"
        // The field keeps the focus, whatever in the launcher is clicked
        onMouseDown={(event) => {
          if (event.target !== input.current) event.preventDefault()
        }}
      >
        <div className="launcher-search">
          <input
            ref={input}
            role="combobox"
            aria-expanded="true"
            aria-controls={`${id}-list`}
            aria-activedescendant={selected === null ? undefined : `${id}-${selected}`}
            aria-autocomplete="list"
            aria-label="Buscar ticker"
            placeholder="Buscar ticker…"
            value={query}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault()
                const step = event.key === 'ArrowDown' ? 1 : -1
                if (selected !== null) select(move(shown, selected, step))
              } else if (event.key === 'Enter') {
                event.preventDefault()
                load(selected)
              } else if (event.key === 'Escape') {
                event.preventDefault()
                onClose()
              } else if (event.key === 'Tab') {
                // The field is all there is to focus: Tab doesn't leave it
                event.preventDefault()
              }
            }}
          />
          <kbd>Esc</kbd>
        </div>
        <ul className="launcher-list" id={`${id}-list`} role="listbox" aria-label="Tickers" ref={list}>
          {shown.length === 0 && <li className="launcher-empty">Escribe un ticker</li>}
          {shown.map((row, index) => {
            if (row.type === 'heading') {
              return (
                <li key={row.label} className="launcher-heading" role="presentation">
                  {row.label}
                </li>
              )
            }
            if (row.type === 'notice') {
              return (
                <li key="notice" className="launcher-notice" role="presentation">
                  {row.text}
                </li>
              )
            }
            const ticker = loadedBy(row)!
            const label = labelOf(ticker)
            return (
              <li
                key={`${row.type}-${ticker.symbol}`}
                id={`${id}-${index}`}
                className="launcher-row"
                role="option"
                aria-selected={index === selected}
                onPointerMove={() => select(index)}
                onClick={() => load(index)}
              >
                <TickerIcon ticker={ticker} withLogo={row.type === 'ticker'} />
                {row.type === 'typed' ? (
                  <span className="launcher-row-typed">
                    cargar «<strong>{row.symbol}</strong>»
                  </span>
                ) : (
                  <span className="launcher-row-text">
                    <strong>{ticker.symbol}</strong>
                    {ticker.name && <span className="launcher-row-name">{ticker.name}</span>}
                  </span>
                )}
                {row.type === 'ticker' && label && <span className="launcher-row-label">{label}</span>}
              </li>
            )
          })}
        </ul>
        <div className="launcher-foot">
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd> navegar
          </span>
          <span>
            <kbd>Enter</kbd> cargar
          </span>
          <span>
            <kbd>Esc</kbd> cerrar
          </span>
        </div>
      </div>
    </div>
  )
}
