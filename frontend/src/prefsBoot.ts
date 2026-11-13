// The page's start: it waits for the kept state (ADR 0013), which the backend
// holds, and tries again while the backend doesn't answer

import { prefs } from './prefs.ts'

// Milliseconds between attempts
const RETRY_MS = 2000

/** Fills the kept state from the backend, telling the user while it can't be reached. */
export async function loadPrefs(into: HTMLElement, wait = (ms: number) => new Promise((done) => setTimeout(done, ms))) {
  for (let attempt = 0; ; attempt++) {
    try {
      await prefs.load()
      into.textContent = ''
      return
    } catch {
      if (attempt === 0) {
        into.textContent = "Can't reach the backend — trying again…"
        into.className = 'boot-notice'
      }
      await wait(RETRY_MS)
    }
  }
}
