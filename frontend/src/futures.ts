// A continuous future (spec 71, ADR 0030): the ticker that names it, how a price of it is written, and when its
// session is closed. Pure.

import { dayET, timeET } from './time.ts'
import type { Span } from './marketStatus.ts'

// What makes a ticker a continuous future: its root followed by this. The backend's rule (futures.py) too
export const SUFFIX = '1!'

// The most decimals a price is written with
const MAX_DECIMALS = 6

/** Whether a ticker is a continuous future (MNQ1!): a root and the suffix. */
export function isContinuous(ticker: string): boolean {
  const typed = ticker.trim()
  return typed.length > SUFFIX.length && typed.endsWith(SUFFIX)
}

/** The root of a continuous future's ticker: MNQ of MNQ1!. */
export function rootOf(ticker: string): string {
  const typed = ticker.trim().toUpperCase()
  return typed.endsWith(SUFFIX) ? typed.slice(0, -SUFFIX.length) : typed
}

/** How many decimals write a price on the product's minimum tick exactly, at most 6: 2 for 0.25, 6 for a 1/64. */
export function priceDecimals(minTick: number): number {
  for (let places = 0; places <= MAX_DECIMALS; places++) {
    if (Math.abs(Number(minTick.toFixed(places)) - minTick) < 1e-9) return places
  }
  return MAX_DECIMALS
}

/**
 * Why a future's chart says it is closed at an instant (Unix seconds), from the sessions IB lists for it: when it
 * opens next, or just "Closed" if none is left; null while a session is on, or when no session is known at all.
 */
export function futureClosed(sessions: readonly Span[], now: number): string | null {
  if (sessions.length === 0 || sessions.some((session) => session.start <= now && now < session.end)) return null
  const next = sessions.filter((session) => session.start > now).sort((a, b) => a.start - b.start)[0]
  return next ? `Closed until ${dayET(next.start)}, ${timeET(next.start)} ET` : 'Closed'
}
