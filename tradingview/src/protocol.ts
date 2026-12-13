// What the three parts of the extension say to each other, and what the backend sends:
// the page's script (TradingView's world) ⇄ the bridge (window.postMessage) ⇄ the service worker
// (chrome.runtime.sendMessage), which alone can reach the backend.

import type { Settings } from './settings'

/** Tags the extension's window messages, among TradingView's own */
export const SOURCE = 'tradegamma-gex'

/** The backend, on this computer (phase 5 makes it a setting) */
export const BACKEND = 'http://127.0.0.1:8000'

export type Metric = 'VOL' | 'OI'

/** A strike's net GEX and its calls' and puts', in dollars per 1 % move */
export interface Bar {
  strike: number
  net: number
  call: number
  put: number
}

/** An expiration's strikes with the largest positive and negative net */
export interface Majors {
  dte: number
  positive: number | null
  negative: number | null
}

export interface MetricProfile {
  bars: Bar[]
  majors: Majors[]
  zero_gamma: number | null
  net_gex: { total: number }
}

/** What GET /api/profile/{symbol} answers (backend/src/gex.py's profile), what the extension uses of it */
export interface Profile {
  symbol: string
  snapshot_id: number | null
  ts: string
  session_date: string
  spot: number
  expirations: { date: string; dte: number; expected_move: number | null }[]
  metrics: Record<Metric, MetricProfile>
}

/** What the backend has of a ticker's GEX */
export type GexState =
  | { kind: 'backend-down' }
  | { kind: 'error'; message: string }
  // Not loaded: its latest recording, if there's one, can still be shown
  | { kind: 'not-loaded'; profile: Profile | null; ib: string }
  // Loaded, and nothing recorded yet: its first snapshot is being taken
  | { kind: 'waiting'; ib: string }
  | { kind: 'ready'; profile: Profile; ib: string }

/** The page's script asks: what's there of a ticker, or to load its GEX */
export type Request = { type: 'state'; ticker: string } | { type: 'load'; ticker: string }

/** What the page's script posts to the bridge: a request for the service worker, numbered to match
 * its reply; or about the settings, which the bridge keeps in chrome.storage.local */
export type PageMessage = { source: typeof SOURCE; to: 'extension' } & (
  | { kind: 'request'; id: number; request: Request }
  | { kind: 'get-settings' }
  | { kind: 'save-settings'; settings: Settings }
)

/** What the bridge posts to the page's script: a request's reply, or the settings, on asking and on each change */
export type ExtensionMessage = { source: typeof SOURCE; to: 'page' } & (
  | { kind: 'reply'; id: number; state: GexState }
  | { kind: 'settings'; settings: Settings }
)
