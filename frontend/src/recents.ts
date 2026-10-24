import { MAX_RECENTS, type Ticker } from './launcher.ts'

// Where this browser keeps the recent tickers
const KEY = 'trade-gamma.recents'

// What was kept may be from another version, or edited by hand
function isTicker(value: unknown): value is Ticker {
  const ticker = value as Ticker
  return (
    typeof ticker === 'object' &&
    ticker !== null &&
    typeof ticker.symbol === 'string' &&
    (ticker.kind === 'stock' || ticker.kind === 'index') &&
    (ticker.name === null || typeof ticker.name === 'string') &&
    (ticker.exchange === null || typeof ticker.exchange === 'string')
  )
}

/** The recent tickers this browser kept: none if it keeps nothing (a private window) or what it kept isn't a list of them. */
export function loadRecents(): Ticker[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(kept) ? kept.filter(isTicker).slice(0, MAX_RECENTS) : []
  } catch {
    return []
  }
}

/** Keeps the recent tickers in this browser, if it lets them be kept. */
export function saveRecents(recents: Ticker[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(recents))
  } catch {
    // Not kept: the next page load starts with none
  }
}
