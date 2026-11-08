import type { Candle } from './types.ts'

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
 * How many candles `next` has before the first of `previous`, when it is the
 * same series with an earlier tramo put in front (same last candle); else 0.
 */
export function prependedCount(previous: readonly Candle[], next: readonly Candle[]): number {
  const first = previous.at(0)
  if (!first || next.at(-1)?.time !== previous.at(-1)?.time) return 0
  const at = next.findIndex((candle) => candle.time === first.time)
  return at > 0 ? at : 0
}
