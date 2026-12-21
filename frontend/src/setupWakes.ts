// What the detectors' confirmed setups do to the companion (spec 70, ADR 0029):
// which wake it, and which of its entries no detector confirmed. Pure.

import { exitMinuteOf, tradesOf } from './bench.ts'
import type { RecommendationCard } from './companion.ts'
import type { Happened } from './companionEvents.ts'
import type { Detection, Signal } from './detectors.ts'
import { intervalSeconds, type Interval } from './interval.ts'
import { regularCandles } from './premarket.ts'
import { candleSession, timeET } from './time.ts'
import type { Candle } from './types.ts'

// A setup confirmed longer ago than this, as while the machine slept, is old
// news: its entry is no longer to be had
const SETUP_AGE_SECONDS = 5 * 60
// A price this close to the detector's is the detector's
const SAME_PRICE = 0.005

type Found = Pick<Detection, 'signals' | 'candles'>

// The session's trades: a confirmation while the trade of an earlier one is
// open is that trade, as in the test bench. Live they are read on the source
// chart's candles, of its interval
function sessionTrades(symbol: string, { signals, candles }: Found, chart: readonly Candle[], interval: Interval) {
  const session = chart.length ? candleSession(chart.at(-1)!) : ''
  const minutes = regularCandles(chart.filter((candle) => candleSession(candle) === session))
  const length = intervalSeconds(interval)
  return tradesOf(signals, { minutes, length, confirmations: candles, exitMinute: exitMinuteOf(symbol) })
}

/** What a setup's wake says of it. */
export const setupText = ({ rule, direction, time }: Pick<Signal, 'rule' | 'direction' | 'time'>): string =>
  `${rule} ${direction} confirmed at ${timeET(time)} ET`

/**
 * The setups that wake the companion at now (Unix seconds): confirmed since it
 * began to watch, the first of its trade, blocked by no N, and with a candle
 * after it, so that the last one of its confirmation candle is final.
 * chart: the source chart's candles, of that interval.
 */
export function setupWakes(
  symbol: string,
  found: Found,
  chart: readonly Candle[],
  interval: Interval,
  since: number,
  now: number,
): Happened[] {
  const newest = chart.at(-1)?.time ?? 0
  return sessionTrades(symbol, found, chart, interval).flatMap(({ signal, repeated }) => {
    const { blocked, ...setup } = signal
    const { rule, direction, level, time } = setup
    if (repeated || blocked.length || time < since || now - time > SETUP_AGE_SECONDS || newest < time) return []
    return [{ symbol, key: `setup:${rule}:${direction}:${level.name}:${time}`, text: setupText(signal), setup, once: true }]
  })
}

/**
 * Whether a card is an entry E1-E4 that no setup of the detectors backs: none
 * confirmed in its direction by then with its trade still open, nor with the
 * card's prices. null when the detectors have no result to tell it by: an
 * interval with no confirmation candle, no ATR yet, no candle closed.
 */
export function unconfirmedEntry(
  card: RecommendationCard,
  found: Found | null,
  chart: readonly Candle[],
  interval: Interval,
): boolean | null {
  if (!found?.candles.length) return null
  const { action, rule, entry, stop, time } = card
  if (action !== 'Open Long' && action !== 'Open Short') return false
  const rules: string[] = rule.match(/\bE[1-4]\b/g) ?? []
  if (!rules.length) return false
  const direction = action === 'Open Long' ? 'long' : 'short'
  const same = (price: number | null, other: number) => price !== null && Math.abs(price - other) < SAME_PRICE
  return !sessionTrades(card.symbol, found, chart, interval).some(({ signal, outcome }) => {
    if (signal.blocked.length || signal.direction !== direction || !rules.includes(signal.rule)) return false
    if (signal.time * 1000 > time) return false
    return (same(entry, signal.entry) && same(stop, signal.stop)) || time / 1000 < (outcome?.exitTime ?? Infinity)
  })
}
