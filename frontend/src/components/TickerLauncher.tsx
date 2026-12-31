import { useEffect, useId, useRef, useState } from 'react'
import { ApiError, fetchSearch, reasonOf } from '../api.ts'
import {
  initialSelection,
  move,
  rows,
  tabAfter,
  TABS,
  typedTicker,
  type LauncherTab,
  type Row,
  type SearchState,
  type Ticker,
} from '../launcher.ts'
import type { SearchMatch } from '../types.ts'
import { DialogBackdrop } from './DialogBackdrop.tsx'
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
      ? 'no search: IB disconnected or not answering'
      : `couldn't search IB (${reasonOf(error)})`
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
  // `add` (the watchlist's "+"): the same search, the ticker chosen is handed
  // to `onLoad` to be added rather than loaded
  mode?: 'load' | 'add'
  onLoad: (ticker: Ticker) => void
  onClose: () => void
}

// What a row loads, if it's not a heading or a notice
function loadedBy(row: Row): Ticker | null {
  if (row.type === 'ticker') return row.ticker
  if (row.type === 'typed') return typedTicker(row.symbol)
  return null
}

// Beside the name: what kind of ticker it is
function tagOf(ticker: Ticker): string {
  return { index: 'INDEX', future: 'FUTURES', stock: 'STOCK' }[ticker.kind]
}

/**
 * The ticker launcher: a search field over the recent tickers that match
 * what's typed, what IB finds for it, and what's typed, to load as it is.
 * Up and down choose, Enter or a click loads, Escape or ×
 * closes.
 */
export function TickerLauncher({ initialQuery, recents, mode = 'load', onLoad, onClose }: Props) {
  const verb = mode === 'add' ? 'add' : 'load'
  const [query, setQuery] = useState(initialQuery)
  // Opens on All every time: the tab isn't kept
  const [tab, setTab] = useState<LauncherTab>('all')
  // IB's answer for what's typed, if it's the last one to come; an answer
  // for what was typed before is never shown
  const [answer, setAnswer] = useState<Answer | null>(null)
  const asked = query.trim()
  const search = !asked ? IDLE : answer?.query === asked ? answer.search : PENDING
  const shown = rows(query, recents, search, tab)
  // The row moved to with the arrows or the pointer, among the rows it was
  // moved among: once what's typed, the recent tickers (a ticker's candles
  // can load with the launcher open) or IB's answer change, the selection
  // is the initial one again
  const [moved, setMoved] = useState<{
    query: string
    recents: Ticker[]
    search: SearchState
    tab: LauncherTab
    index: number
  } | null>(null)
  const selected =
    moved && moved.query === query && moved.recents === recents && moved.search === search && moved.tab === tab
      ? moved.index
      : initialSelection(query, shown, tab)
  const select = (index: number) => setMoved({ query, recents, search, tab, index })
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const id = useId()

  // With the caret after what it opened with, to type on
  useEffect(() => {
    const field = input.current
    field?.focus()
    field?.setSelectionRange(field.value.length, field.value.length)
  }, [])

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
    <DialogBackdrop field={input}>
      <div className="launcher" role="dialog" aria-modal="true" aria-label={mode === 'add' ? 'Add to watchlist' : 'Change ticker'}>
        <div className="launcher-search" data-dialog-handle>
          <input
            ref={input}
            role="combobox"
            aria-expanded="true"
            aria-controls={`${id}-list`}
            aria-activedescendant={selected === null ? undefined : `${id}-${selected}`}
            aria-autocomplete="list"
            aria-label="Search ticker"
            placeholder="Search ticker…"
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
                // Tab and Shift+Tab change tab; the field keeps its focus
                event.preventDefault()
                setTab(tabAfter(tab, event.shiftKey ? -1 : 1))
              }
            }}
          />
          <button
            type="button"
            className="dialog-close"
            aria-label="Close"
            title="Close"
            tabIndex={-1}
            onClick={onClose}
          >
            ×
          </button>
        </div>
        <div className="launcher-tabs" role="tablist" aria-label="Kind of ticker">
          {TABS.map((candidate) => (
            <button
              key={candidate.id}
              type="button"
              role="tab"
              tabIndex={-1}
              aria-selected={candidate.id === tab}
              className="launcher-tab"
              // The field keeps its focus
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => setTab(candidate.id)}
            >
              {candidate.label}
            </button>
          ))}
        </div>
        <ul className="launcher-list" id={`${id}-list`} role="listbox" aria-label="Tickers" ref={list}>
          {shown.length === 0 && <li className="launcher-empty">Type a ticker</li>}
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
                    {verb} “<strong>{row.symbol}</strong>”
                  </span>
                ) : (
                  <span className="launcher-row-text">
                    <span className="launcher-row-head">
                      <strong>{ticker.symbol}</strong>
                      {row.type === 'ticker' && <span className="launcher-row-tag">{tagOf(ticker)}</span>}
                    </span>
                    {ticker.name && <span className="launcher-row-name">{ticker.name}</span>}
                  </span>
                )}
                {row.type === 'ticker' && ticker.exchange && (
                  <span className="launcher-row-label">{ticker.exchange}</span>
                )}
              </li>
            )
          })}
        </ul>
        <div className="launcher-foot" data-dialog-handle>
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd> navigate
          </span>
          <span>
            <kbd>Enter</kbd> {verb}
          </span>
          <span>
            <kbd>Tab</kbd> tab
          </span>
          <span>
            <kbd>Esc</kbd> close
          </span>
        </div>
      </div>
    </DialogBackdrop>
  )
}
