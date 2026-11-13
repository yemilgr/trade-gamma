// The page's start: it waits for the kept state (ADR 0013), which the backend
// holds, and tries again while the backend doesn't answer; then it imports
// what the page kept in localStorage before (prefsMigration.ts)

import { keepState } from './api.ts'
import { CLIENT_ID, prefs, type KeptKey } from './prefs.ts'
import { MOVED, importLocalStorage } from './prefsMigration.ts'
import { cacheTheme, loadTheme } from './theme.ts'

// Milliseconds between attempts
const RETRY_MS = 2000

/** Imports the old localStorage into the backend: what it sent. */
async function importOld(): Promise<Partial<Record<KeptKey, unknown>>> {
  try {
    return await importLocalStorage(localStorage, prefs.entries(), (key, value) =>
      keepState(key, value, CLIENT_ID),
      MOVED,
    )
  } catch {
    return {} // localStorage itself is blocked
  }
}

/**
 * Fills the kept state from the backend, telling the user while it can't be
 * reached, and brings in what this browser kept before: the values sent are
 * laid in the cache, so the modules read them as they load.
 */
export async function loadPrefs(
  into: HTMLElement,
  wait = (ms: number) => new Promise((done) => setTimeout(done, ms)),
  migrate = importOld,
) {
  for (let attempt = 0; ; attempt++) {
    try {
      await prefs.load()
      break
    } catch {
      if (attempt === 0) {
        into.textContent = "Can't reach the backend — trying again…"
        into.className = 'boot-notice'
      }
      await wait(RETRY_MS)
    }
  }
  into.textContent = ''
  into.className = ''
  for (const [key, value] of Object.entries(await migrate())) prefs.hear(key, value)
  // The copy index.html reads before the first paint follows the backend's theme
  if (prefs.get('theme') !== undefined) cacheTheme(loadTheme())
}
