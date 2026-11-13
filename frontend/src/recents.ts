import { prefs } from './prefs.ts'
import { MAX_RECENTS, type Ticker } from './launcher.ts'

// The kept state's key (ADR 0013)
const KEY = 'recents'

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
  const kept = prefs.get(KEY)
  return Array.isArray(kept) ? kept.filter(isTicker).slice(0, MAX_RECENTS) : []
}

/** Keeps the recent tickers in this browser, if it lets them be kept. */
export function saveRecents(recents: Ticker[]) {
  prefs.set(KEY, recents)
}
