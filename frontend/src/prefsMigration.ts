// The one-time import of what the page kept in `localStorage` before the kept
// state lived in the backend (ADR 0013, spec 40): each `trade-gamma.*` key the
// backend doesn't hold is sent to it, and the local copy goes. The theme's
// stays, as the page start's cache (theme.ts, index.html).

import { refusedForGood } from './api.ts'
import { KEPT_KEYS, type KeptKey } from './prefs.ts'

const PREFIX = 'trade-gamma.'

// The keys whose module reads the kept state, not localStorage: only these are
// imported, so a module still on localStorage keeps what it kept. All of them
// now (the settings' window was the last).
export const MOVED: readonly KeptKey[] = [
  'settings',
  'theme',
  'theme-pair',
  'layout',
  'liquidity-layers',
  'gex-layers',
  'indicators',
  'interval',
  'recents',
  'toasts',
  'account',
  'watchlist',
  // New with the backend's kept state: nothing of it in localStorage, so nothing to import
  'logs',
  'drawing-styles',
  'trail',
  'bracket',
  'chart-colors',
  'position-tabs',
  'alerts',
  'companion',
  'font',
  'internals',
  'journal',
  'pnl-flash',
]

// What of a Storage the import uses
export type OldStorage = {
  getItem(key: string): string | null
  removeItem(key: string): void
}

// Kept as the plain string, not as JSON
const PLAIN: readonly KeptKey[] = ['theme', 'interval']

// Left in localStorage once imported: index.html reads it before the page loads
const STAYS: readonly KeptKey[] = ['theme']

/** The value a key was kept as, undefined if it can't be read. */
function parse(key: KeptKey, raw: string): unknown {
  if (PLAIN.includes(key)) return raw.trim() === '' ? undefined : raw
  try {
    const value: unknown = JSON.parse(raw)
    return value === null ? undefined : value
  } catch {
    return undefined
  }
}

/**
 * Sends the backend each key it lacks (`kept` is what it holds), through
 * `put`, and removes the local copies: of what it sent or refused for good,
 * of what couldn't be read and of what the backend held already. A copy the
 * backend couldn't be reached for stays, to be sent at the next start.
 * Only the `keys` given (all by default). Returns the values that were sent.
 */
export async function importLocalStorage(
  storage: OldStorage,
  kept: Readonly<Record<string, unknown>>,
  put: (key: KeptKey, value: unknown) => Promise<void>,
  keys: readonly KeptKey[] = KEPT_KEYS,
): Promise<Partial<Record<KeptKey, unknown>>> {
  const imported: Partial<Record<KeptKey, unknown>> = {}
  for (const key of keys) {
    const old = PREFIX + key
    try {
      const raw = storage.getItem(old)
      if (raw === null) continue
      const value = key in kept ? undefined : parse(key, raw)
      if (value !== undefined) {
        try {
          await put(key, value)
          imported[key] = value
        } catch (error) {
          // Not reached: it stays for the next start
          if (!refusedForGood(error)) continue
        }
      }
      if (!STAYS.includes(key)) storage.removeItem(old)
    } catch {
      // Storage that can't be read or written: nothing to import
    }
  }
  return imported
}
