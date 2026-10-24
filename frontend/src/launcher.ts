// The ticker launcher's rows and selection, apart from React and the DOM
// (.scratch/04-lanzador-de-tickers/spec.md)

// A stock or ETF (IB lists both as STK), or an index
export type Kind = 'stock' | 'index'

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

/** A ticker typed in: an index by its name, else a stock with nothing known but its symbol. */
export function typedTicker(symbol: string): Ticker {
  const index = INDICES[symbol]
  return index
    ? { symbol, name: index.name, kind: 'index', exchange: index.exchange }
    : { symbol, name: null, kind: 'stock', exchange: null }
}

// The most recent tickers kept: as many as fit with no scroll
export const MAX_RECENTS = 8

/**
 * The recent tickers with one loaded: it goes first, and the oldest past 8
 * drops out. A ticker typed in keeps the name and exchange it had.
 */
export function remember(recents: Ticker[], loaded: Ticker): Ticker[] {
  const before = recents.find((recent) => recent.symbol === loaded.symbol)
  const first = {
    ...loaded,
    name: loaded.name ?? before?.name ?? null,
    exchange: loaded.exchange ?? before?.exchange ?? null,
  }
  const others = recents.filter((recent) => recent !== before)
  return [first, ...others].slice(0, MAX_RECENTS)
}

// A section's heading, a ticker to load, or what's typed, to load as it is
export type Row =
  | { type: 'heading'; label: string }
  | { type: 'ticker'; ticker: Ticker }
  | { type: 'typed'; symbol: string }

/**
 * The launcher's rows for what's typed: the recent tickers that match it,
 * under RECIENTES; and last, what's typed, to load as it is, unless a row
 * has that symbol.
 */
export function rows(query: string, recents: Ticker[]): Row[] {
  const typed = query.trim().toUpperCase()
  const matching = recents.filter(
    (ticker) => ticker.symbol.startsWith(typed) || ticker.name?.toUpperCase().includes(typed),
  )
  const shown: Row[] = []
  if (matching.length > 0) {
    shown.push(
      { type: 'heading', label: 'RECIENTES' },
      ...matching.map((ticker): Row => ({ type: 'ticker', ticker })),
    )
  }
  if (typed && !matching.some((ticker) => ticker.symbol === typed)) {
    shown.push({ type: 'typed', symbol: typed })
  }
  return shown
}

/**
 * The row selected as what's typed changes: the one whose symbol it is, else
 * the first past the headings; null with none.
 */
export function initialSelection(query: string, shown: Row[]): number | null {
  const typed = query.trim().toUpperCase()
  const exact = shown.findIndex((row) => row.type === 'ticker' && row.ticker.symbol === typed)
  const first = exact === -1 ? shown.findIndex((row) => row.type !== 'heading') : exact
  return first === -1 ? null : first
}

/**
 * The row selected a step down (1) or up (-1) from the one that is, past
 * the headings; the same one at either end, with no wrapping round.
 */
export function move(shown: Row[], selected: number, step: 1 | -1): number {
  for (let next = selected + step; next >= 0 && next < shown.length; next += step) {
    if (shown[next].type !== 'heading') return next
  }
  return selected
}
