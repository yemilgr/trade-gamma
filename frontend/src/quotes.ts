// The watchlist's live quotes (spec 23): what the backend sends of each
// symbol and how the sidebar shows it, pure

import type { ConnectionStatus } from './ws.ts'

// A true minus, as the drawings' and the account's labels have
const MINUS = '−'

const CENTS = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

/** A symbol's quote as the backend sends it: null where IB sent nothing. */
export type Quote = {
  symbol: string
  last: number | null
  prev_close: number | null
  subscribed: boolean
}

export type QuoteTone = 'positive' | 'negative' | 'neutral'

// Rounded to what's shown, so a move too small to show has no sign or colour
function roundToShown(value: number): number {
  return Math.round(value * 100) / 100
}

/** The last price with two decimals; `--` where there is none. */
export function formatLast(quote: Quote): string {
  return quote.last === null || !quote.subscribed ? '--' : CENTS.format(quote.last)
}

/** The change from the previous close and its share of that close (in %); null if either price is unknown. */
export function changeOf(quote: Quote): { change: number; percent: number } | null {
  const { last, prev_close: close } = quote
  if (!quote.subscribed || last === null || close === null || close === 0) return null
  const change = last - close
  return { change, percent: (change / close) * 100 }
}

function signed(value: number, suffix: string): string {
  const shown = roundToShown(value)
  const sign = shown > 0 ? '+' : shown < 0 ? MINUS : ''
  return `${sign}${CENTS.format(Math.abs(shown))}${suffix}`
}

/** The change, `+2.40`, `−1.20`, `0.00`; `--` where unknown. */
export function formatChange(quote: Quote): string {
  const found = changeOf(quote)
  return found === null ? '--' : signed(found.change, '')
}

/** The change over the previous close, `+0.31%`; `--` where unknown. */
export function formatChangePercent(quote: Quote): string {
  const found = changeOf(quote)
  return found === null ? '--' : signed(found.percent, '%')
}

/** What colours Chg and Chg%: nothing for zero as shown, or unknown. */
export function quoteTone(quote: Quote): QuoteTone {
  const found = changeOf(quote)
  if (found === null) return 'neutral'
  const shown = roundToShown(found.change)
  return shown > 0 ? 'positive' : shown < 0 ? 'negative' : 'neutral'
}

export const NO_SUBSCRIPTION_TITLE = 'No market data subscription'

/** The tooltip of a row: why it has no prices, if IB refused them. */
export function quoteTitle(quote: Quote): string | undefined {
  return quote.subscribed ? undefined : NO_SUBSCRIPTION_TITLE
}

/** Whether the prices shown are old: IB dropped (the backend says so) or the backend is gone. */
export function isStale(serverStale: boolean, status: ConnectionStatus): boolean {
  return serverStale || status === 'no-backend'
}

/** The sidebar's notice while the prices are stale. */
export function quoteNotice(stale: boolean): string | null {
  return stale ? 'stale: showing the last values heard' : null
}

export const WATCH_WATCHLIST_MESSAGE = JSON.stringify({ type: 'watch_watchlist' })
export const UNWATCH_WATCHLIST_MESSAGE = JSON.stringify({ type: 'unwatch_watchlist' })

/** The message that has the backend send the quotes while the sidebar is open, and stop when it is not. */
export function watchMessage(open: boolean): string {
  return open ? WATCH_WATCHLIST_MESSAGE : UNWATCH_WATCHLIST_MESSAGE
}
