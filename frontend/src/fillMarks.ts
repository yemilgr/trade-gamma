// Fill marks (spec 33, ADR 0008): the triangles a chart draws where an order
// of the account was executed, one per order. Pure.

import { dayET } from './time.ts'
import type { Candle } from './types.ts'

/** An order's executions together, as the backend sends them (`/api/fill-marks`, `fill_mark`). */
export type FillMark = {
  // Unique to the order and the contract; a mark that grows keeps it
  id: string
  con_id: number
  symbol: string
  sec_type: string
  expiry: string | null
  strike: number | null
  right: string | null
  action: 'BUY' | 'SELL'
  shares: number
  // The mean price of its executions, weighted by shares
  price: number
  // When the first of them happened, Unix seconds
  time: number
}

export type FillMarkMessage = { type: 'fill_mark'; mark: FillMark }

/** What a chart shows: a ticker's shares, or one option contract. */
export type MarkTarget = { kind: 'ticker'; symbol: string } | { kind: 'contract'; conId: number }

/** A mark on a candle: where the chart draws its triangle. */
export type PlacedMark = {
  id: string
  // The start of the candle it falls on, Unix seconds
  time: number
  price: number
  action: 'BUY' | 'SELL'
  // The text beside the triangle, `+100` or `-50`
  text: string
  // How many marks of the same side are already on that candle, for stacking them away from the price
  depth: number
}

/** The marks with this one in place of its earlier self, or added. */
export function withMark(marks: readonly FillMark[], mark: FillMark): FillMark[] {
  const at = marks.findIndex((m) => m.id === mark.id)
  if (at === -1) return [...marks, mark]
  return marks.map((m, i) => (i === at ? mark : m))
}

/** The marks of the shares of a ticker, or of an option contract, as a chart of it shows. */
export function marksOf(marks: readonly FillMark[], target: MarkTarget): FillMark[] {
  return marks.filter((mark) =>
    target.kind === 'contract'
      ? mark.con_id === target.conId
      : mark.sec_type !== 'OPT' && mark.symbol === target.symbol,
  )
}

/** `+100` for a purchase, `-50` for a sale; fractions as they are. */
export function markText(mark: FillMark): string {
  const shares = Number.isInteger(mark.shares) ? String(mark.shares) : String(+mark.shares.toFixed(4))
  return `${mark.action === 'BUY' ? '+' : '-'}${shares}`
}

/**
 * The marks on the candles of a chart, each on the last candle that starts
 * at or before its time, on the same day (an option that didn't trade in that
 * minute has no candle for it, so it falls on the one before; a mark before
 * the first candle, or of another day, is left out). A mark past the last
 * candle's end is on the last one: the live candle is not drawn yet. Marks
 * of one side on one candle stack, the first nearest the price.
 */
export function placeMarks(marks: readonly FillMark[], candles: readonly Candle[]): PlacedMark[] {
  if (candles.length === 0) return []
  const placed: PlacedMark[] = []
  const stacks = new Map<string, number>()
  for (const mark of [...marks].sort((a, b) => a.time - b.time || a.id.localeCompare(b.id))) {
    const candle = candleAt(candles, mark.time)
    if (candle === null || dayET(candle.time) !== dayET(mark.time)) continue
    const time = candle.time
    const key = `${time}:${mark.action}`
    const depth = stacks.get(key) ?? 0
    stacks.set(key, depth + 1)
    placed.push({ id: mark.id, time, price: mark.price, action: mark.action, text: markText(mark), depth })
  }
  return placed
}

// The last candle starting at or before the instant, by bisection; none if it is before them all
function candleAt(candles: readonly Candle[], ts: number): Candle | null {
  let low = 0
  let high = candles.length - 1
  let found: Candle | null = null
  while (low <= high) {
    const middle = (low + high) >> 1
    if (candles[middle].time <= ts) {
      found = candles[middle]
      low = middle + 1
    } else high = middle - 1
  }
  return found
}
