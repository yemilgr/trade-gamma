// For the tests of the modules that read the kept state (ADR 0013): lays in
// `prefs` what a browser's localStorage held before it, as the old
// `trade-gamma.*` strings, and mirrors back into the same object what the
// module keeps, so a test can read it the way it did. Nothing is sent anywhere.

import { KEPT_KEYS, isKeptKey, prefs, type KeptKey } from './prefs.ts'

const PREFIX = 'trade-gamma.'
// Kept as the plain string, not as JSON
const PLAIN: readonly KeptKey[] = ['theme', 'interval']

let stop: (() => void) | null = null

/**
 * Makes `store` what the page kept: each key is parsed into the kept state
 * (what isn't JSON is as if nothing was kept), and what the modules keep
 * from now on is written back to `store`. `'throws'` is a page that kept
 * nothing and can keep nothing.
 */
export function stubStorage(store: Record<string, string> | 'throws') {
  stop?.()
  stop = null
  const kept: Partial<Record<KeptKey, unknown>> = {}
  if (store !== 'throws') {
    for (const [name, raw] of Object.entries(store)) {
      const key = name.slice(PREFIX.length)
      if (!name.startsWith(PREFIX) || !isKeptKey(key)) continue
      if (PLAIN.includes(key)) {
        kept[key] = raw
        continue
      }
      try {
        kept[key] = JSON.parse(raw)
      } catch {
        // Not JSON: nothing kept
      }
    }
  }
  prefs.seed(kept)
  if (store === 'throws') return
  stop = prefs.subscribe(() => {
    for (const key of KEPT_KEYS) {
      const value = prefs.get(key)
      if (value === undefined) delete store[PREFIX + key]
      else store[PREFIX + key] = PLAIN.includes(key) ? String(value) : JSON.stringify(value)
    }
  })
}
