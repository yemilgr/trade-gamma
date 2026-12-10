// Noticing the machine slept: what the charts heard while it did is gone, so
// they are asked for again (useWake). The alerts, which go on hearing with the
// page out of sight, only start over with a sleep (useSleep).

import { useEffect } from 'react'

/** How long the page can go unseen before it counts as having slept, in ms. */
export const WAKE_AFTER_MS = 30_000
const TICK_MS = 5_000
// A hidden page's timers are held back, to one a minute at the slowest
const HIDDEN_ASLEEP_AFTER_MS = 90_000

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

// The last time the page ran, and whether it was hidden from then on
type Tick = { at: number; hidden: boolean }

/** Whether the page did not run for longer than it being hidden or not explains: the machine slept. */
export function asleep(last: Tick, now: number): boolean {
  return slept(last.at, now, last.hidden ? HIDDEN_ASLEEP_AFTER_MS : WAKE_AFTER_MS)
}

/**
 * Calls onSleep when the machine slept. Not when the page only comes back into
 * view: its timer goes on while hidden, and every change of visibility is a tick.
 */
export function useSleep(onSleep: () => void) {
  useEffect(() => {
    const tick = (): Tick => ({ at: Date.now(), hidden: document.visibilityState !== 'visible' })
    let last = tick()
    const check = () => {
      const now = tick()
      if (asleep(last, now.at)) onSleep()
      last = now
    }
    const timer = window.setInterval(check, TICK_MS)
    document.addEventListener('visibilitychange', check)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
    }
  }, [onSleep])
}
