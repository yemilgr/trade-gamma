// Noticing the machine slept: what the charts heard while it did is gone, so
// they are asked for again.

import { useEffect } from 'react'

/** How long the page can go unseen before it counts as having slept, in ms. */
export const WAKE_AFTER_MS = 30_000
const TICK_MS = 5_000

/** Whether more than limit ms passed since the page was last seen (0: never seen). */
export function slept(lastSeen: number, now: number, limit = WAKE_AFTER_MS): boolean {
  return lastSeen > 0 && now - lastSeen > limit
}

/**
 * Calls onWake when the page comes back after sleeping or being hidden for
 * longer than WAKE_AFTER_MS: its timers stopped with the machine, or it was
 * out of sight. A hidden page's throttled timers don't count as seen.
 */
export function useWake(onWake: () => void) {
  useEffect(() => {
    let lastSeen = Date.now()
    const check = () => {
      if (document.visibilityState !== 'visible') return
      const now = Date.now()
      if (slept(lastSeen, now)) onWake()
      lastSeen = now
    }
    const timer = window.setInterval(check, TICK_MS)
    document.addEventListener('visibilitychange', check)
    window.addEventListener('online', onWake)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('online', onWake)
    }
  }, [onWake])
}
