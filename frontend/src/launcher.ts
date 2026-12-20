// The ticker launcher's rows and selection, apart from React and the DOM
// (.scratch/04-lanzador-de-tickers/spec.md)

import { isContinuous, SUFFIX } from './futures.ts'

// A stock or ETF (IB lists both as STK), an index, or a continuous future (spec 71)
export type Kind = 'stock' | 'index' | 'future'

// What a row shows of a ticker: its name and primary exchange, if known
export type Ticker = { symbol: string; name: string | null; kind: Kind; exchange: string | null }

// The indices the backend profiles (its INDICES): their names and exchanges,
// and the monogram and color that stand for their logos
export const INDICES: Record<
  string,
  { name: string; exchange: string; monogram: string; color: string }
> = {
  SPX: { name: 'S&P 500', exchange: 'CBOE', monogram: '500', color: '#c62828' },
  NDX: { name: 'Nasdaq 100', exchange: 'NASDAQ', monogram: '100', color: '#1e88a8' },
  RUT: { name: 'Russell 2000', exchange: 'RUSSELL', monogram: '2000', color: '#6a4fb3' },
}

/**
 * A ticker typed in: a continuous future with its suffix (MNQ1!), an index by its name, else a stock with nothing
 * known but its symbol.
 */
export function typedTicker(symbol: string): Ticker {
  if (isContinuous(symbol)) return { symbol, name: null, kind: 'future', exchange: null }
  const index = INDICES[symbol]
  return index
    ? { symbol, name: index.name, kind: 'index', exchange: index.exchange }
    : { symbol, name: null, kind: 'stock', exchange: null }
}

/** What a symbol typed loads in a tab: in Futures, the continuous future of its root; elsewhere, as it is. */
export function loadedSymbol(typed: string, tab: LauncherTab): string {
  return tab === 'futures' && !isContinuous(typed) ? `${typed}${SUFFIX}` : typed
}

// The most recent tickers kept: as many as fit with no scroll
export const MAX_RECENTS = 8

// A ticker with the name and exchange it lacks, if known elsewhere
function filled(ticker: Ticker, known: Ticker | undefined): Ticker {
  return {
    ...ticker,
    name: ticker.name ?? known?.name ?? null,
    exchange: ticker.exchange ?? known?.exchange ?? null,
  }
}

/**
 * The recent tickers with one loaded: it goes first, and the oldest past 8
 * drops out. A ticker typed in keeps the name and exchange it had.
 */
export function remember(recents: Ticker[], loaded: Ticker): Ticker[] {
  const before = recents.find((recent) => recent.symbol === loaded.symbol)
  const first = filled(loaded, before)
  const others = recents.filter((recent) => recent !== before)
  return [first, ...others].slice(0, MAX_RECENTS)
}

// Where IB's search for what's typed is at: not asked (nothing typed),
// waiting for its answer, failed and why, or its answer
export type SearchState =
  | { state: 'idle' }
  | { state: 'pending' }
  | { state: 'failed'; reason: string }
  | { state: 'done'; matches: Ticker[] }

// The launcher's tabs, in order: All, only stocks and ETFs, only futures, only indices
export type LauncherTab = 'all' | 'stocks' | 'futures' | 'indices'
export const TABS: { id: LauncherTab; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'stocks', label: 'Stocks' },
  { id: 'futures', label: 'Futures' },
  { id: 'indices', label: 'Indices' },
]
const TAB_KIND: Record<Exclude<LauncherTab, 'all'>, Kind> = {
  stocks: 'stock',
  futures: 'future',
  indices: 'index',
}

/** The tab a step on (1) or back (-1) from one, round the ends. */
export function tabAfter(tab: LauncherTab, step: 1 | -1): LauncherTab {
  const at = TABS.findIndex((candidate) => candidate.id === tab)
  return TABS[(at + step + TABS.length) % TABS.length].id
}

// A section's heading, a word on where IB's search is at, a ticker to
// load, or what's typed, to load as it is
export type Row =
  | { type: 'heading'; label: string }
  | { type: 'notice'; text: string }
  | { type: 'ticker'; ticker: Ticker }
  | { type: 'typed'; symbol: string }

/**
 * The launcher's rows for what's typed: the recent tickers that match it,
 * under RECIENTES, named after what IB finds if they have no name; what IB
 * finds but those, under RESULTADOS; and last, what's typed, to load as it
 * is, unless a row has that symbol.
 */
export function rows(
  query: string,
  recents: Ticker[],
  search: SearchState,
  tab: LauncherTab = 'all',
): Row[] {
  const asTyped = query.trim().toUpperCase()
  // What loading it loads: in Futures a root is its continuous future
  const typed = asTyped && loadedSymbol(asTyped, tab)
  const inTab = (ticker: Ticker) => tab === 'all' || TAB_KIND[tab] === ticker.kind
  const matches = search.state === 'done' ? search.matches.filter(inTab) : []
  const matching = recents
    .filter(inTab)
    .filter(
      (ticker) =>
        ticker.symbol.startsWith(asTyped) || ticker.name?.toUpperCase().includes(asTyped),
    )
    .map((ticker) => filled(ticker, matches.find((match) => match.symbol === ticker.symbol)))
  const listed = new Set(matching.map((ticker) => ticker.symbol))
  const found = matches.filter((match) => !listed.has(match.symbol))
  const shown: Row[] = []
  if (matching.length > 0) {
    shown.push(
      { type: 'heading', label: 'RECENT' },
      ...matching.map((ticker): Row => ({ type: 'ticker', ticker })),
    )
  }
  if (found.length > 0) {
    shown.push(
      { type: 'heading', label: `RESULTS (${found.length})` },
      ...found.map((ticker): Row => ({ type: 'ticker', ticker })),
    )
  } else if (search.state === 'pending' || search.state === 'failed') {
    const text = search.state === 'pending' ? 'searching…' : search.reason
    shown.push({ type: 'heading', label: 'RESULTS' }, { type: 'notice', text })
  }
  if (
    typed &&
    !listed.has(typed) &&
    !found.some((ticker) => ticker.symbol === typed) &&
    // In Indices only an index's row is offered, or a future's by its suffix; elsewhere as ever
    (tab !== 'indices' || typedTicker(typed).kind !== 'stock')
  ) {
    shown.push({ type: 'typed', symbol: typed })
  }
  if (typed && shown.length === 0) shown.push({ type: 'notice', text: 'No matches' })
  return shown
}

// Whether a row loads something: not a heading or a notice
function loads(row: Row): boolean {
  return row.type === 'ticker' || row.type === 'typed'
}

/**
 * The row selected as what's typed changes: the one whose symbol it is, else
 * the first that loads something; null with none.
 */
export function initialSelection(
  query: string,
  shown: Row[],
  tab: LauncherTab = 'all',
): number | null {
  const typed = loadedSymbol(query.trim().toUpperCase(), tab)
  const exact = shown.findIndex((row) => row.type === 'ticker' && row.ticker.symbol === typed)
  const first = exact === -1 ? shown.findIndex(loads) : exact
  return first === -1 ? null : first
}

/**
 * The row selected a step down (1) or up (-1) from the one that is, past
 * the headings and notices; the same one at either end, with no wrapping
 * round.
 */
export function move(shown: Row[], selected: number, step: 1 | -1): number {
  for (let next = selected + step; next >= 0 && next < shown.length; next += step) {
    if (loads(shown[next])) return next
  }
  return selected
}
