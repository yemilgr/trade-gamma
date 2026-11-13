import { isPremarket } from './premarket.ts'
import type { Candle } from './types.ts'

/**
 * What earlier candles belong to: a ticker, interval and session, and whether the pre-market was loaded with
 * them (a candle marked premarket among the loaded ones), which turning the setting on or off changes.
 */
export type EarlierView = { symbol: string; interval: string; session: string | null; premarket: boolean }

/** The view of the loaded candles: the pre-market is on when any of them is of it. */
export function viewOf(
  loaded: { symbol: string; interval: string; session: string | null },
  candles: readonly Candle[],
): EarlierView {
  return { symbol: loaded.symbol, interval: loaded.interval, session: loaded.session, premarket: candles.some(isPremarket) }
}

/** Whether earlier candles kept for one view still hold for another: all the same, the pre-market too. */
export function sameView(a: EarlierView, b: EarlierView): boolean {
  return a.symbol === b.symbol && a.interval === b.interval && a.session === b.session && a.premarket === b.premarket
}

/** A chart's visible range, in logical bar indexes. */
export type Range = { from: number; to: number }

/** How close to the first loaded candle (in bars) the view asks for earlier ones. */
export const EARLIER_THRESHOLD = 50

/** Whether the view has reached the edge of what's loaded (the first candle is at firstIndex). */
export function needsEarlier(
  range: Range | null,
  firstIndex: number,
  threshold = EARLIER_THRESHOLD,
): boolean {
  return range !== null && range.from - firstIndex < threshold
}

/** The earlier candles before the loaded ones, in time order, none twice (the loaded one wins). */
export function prepend(loaded: Candle[], earlier: Candle[]): Candle[] {
  if (earlier.length === 0) return loaded
  const have = new Set(loaded.map((candle) => candle.time))
  const fresh = earlier.filter((candle) => !have.has(candle.time)).sort((a, b) => a.time - b.time)
  return fresh.length === 0 ? loaded : [...fresh, ...loaded]
}

/** The visible range moved along with `added` candles put before it. */
export function shiftRange(range: Range, added: number): Range {
  return { from: range.from + added, to: range.to + added }
}

/**
 * Whether a change of the visible range asks for earlier candles, given the
 * range's `from` before it (`null` when it is the first heard since the
 * candles changed: the initial fit or a prepend, which never asks). Only the
 * view moving left (or entering the edge) within the threshold asks, so a
 * range that merely stays there, or is set by the chart itself, asks nothing
 * and a prepend that leaves the view at the edge doesn't chain. `entering`
 * is a view that came to the edge from beyond the threshold.
 */
export function edgeRequest(
  range: Range | null,
  previousFrom: number | null,
  firstIndex: number,
  threshold = EARLIER_THRESHOLD,
): { ask: boolean; entering: boolean } {
  if (!range || previousFrom === null || !needsEarlier(range, firstIndex, threshold)) {
    return { ask: false, entering: false }
  }
  const entering = !needsEarlier({ from: previousFrom, to: previousFrom }, firstIndex, threshold)
  return { ask: entering || range.from < previousFrom, entering }
}

/**
 * How many candles `next` has before the first of `previous`, when it is the
 * same series with an earlier tramo put in front; else 0. The tail may have
 * changed in the same batch (a live candle): what counts is the previous
 * first candle (and the second, if any) found together at that index.
 */
export function prependedCount(previous: readonly Candle[], next: readonly Candle[]): number {
  const first = previous.at(0)
  if (!first) return 0
  const at = next.findIndex((candle) => candle.time === first.time)
  if (at <= 0) return 0
  const second = previous.at(1)
  return second && next[at + 1]?.time !== second.time ? 0 : at
}
