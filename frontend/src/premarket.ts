// The premarket's model (spec 30): which candles are of the 4:00-9:30 ET hours, the stretches the background
// band covers, and the intervals that can show it. Pure.

import { INTERVALS, intervalSeconds, type Interval } from './interval.ts'
import { candleSession } from './time.ts'
import type { Candle } from './types.ts'

// The 9:30 ET open, in seconds from midnight
const OPEN_SECONDS = 9.5 * 3600

/** A stretch of consecutive premarket candles, by the times of its first and last. */
export type Band = { from: number; to: number }

/**
 * Whether the backend marked the candle as premarket, or as a future's overnight: outside the regular
 * hours, the stretch the background band covers and the premarket's layers treat alike (spec 71).
 */
export function isPremarket(candle: Candle): boolean {
  return candle.premarket === true || candle.overnight === true
}

/** Whether the candles are a future's (spec 71): they carry their Globex session, as a stock's don't. */
export function isFutureCandles(candles: readonly Candle[]): boolean {
  return candles.at(-1)?.session !== undefined
}

/** The candles of the regular hours: those not marked. The same list when none is. */
export function regularCandles(candles: readonly Candle[]): readonly Candle[] {
  return candles.some(isPremarket) ? candles.filter((candle) => !isPremarket(candle)) : candles
}

/**
 * The stretches of premarket candles, one per session: a regular candle between,
 * or another session (candleSession), starts a new one.
 */
export function premarketBands(candles: readonly Candle[]): Band[] {
  const bands: Band[] = []
  let open: Band | null = null
  let session = ''
  for (const candle of candles) {
    if (!isPremarket(candle)) {
      open = null
      continue
    }
    const candleOf = candleSession(candle)
    if (open && candleOf === session) {
      open.to = candle.time
    } else {
      open = { from: candle.time, to: candle.time }
      session = candleOf
      bands.push(open)
    }
  }
  return bands
}

/** Whether the interval shows the premarket: those whose candles divide the 9:30 open (1 to 30 minutes). */
export function premarketAllowed(interval: Interval): boolean {
  return INTERVALS.includes(interval) && intervalSeconds(interval) < 3600 && OPEN_SECONDS % intervalSeconds(interval) === 0
}

/** The setting's tooltip, its intervals those premarketAllowed gives: "Intraday intervals of 1, 2 and 3 minutes only". */
export function premarketHint(): string {
  const minutes = INTERVALS.filter(premarketAllowed).map((interval) => String(intervalSeconds(interval) / 60))
  return `Intraday intervals of ${minutes.slice(0, -1).join(', ')} and ${minutes.at(-1)} minutes only`
}

/** The legend's notice when the backend couldn't bring the premarket (its X-Premarket-Error), none otherwise. */
export function premarketNotice(reason: string | null): string | null {
  return reason ? `Pre-market candles unavailable: ${reason}` : null
}
