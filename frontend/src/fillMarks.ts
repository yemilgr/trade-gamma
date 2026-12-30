// Fill marks (spec 33, ADR 0008): the triangles a chart draws where an order
// of the account was executed, one per order. Pure.

import { newPosition, POSITION_REWARD, roundPrice, type Position } from './drawings.ts'
import { isContinuous, rootOf } from './futures.ts'
import { intervalSeconds, type Interval } from './interval.ts'
import { candleEnd, dayET } from './time.ts'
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
  // Its order opened a position (an Open of shares or a bought option), not a Close or an order of TWS's
  opens?: boolean
  // The drawn position its order was entered from (spec 75), null for any other
  drawing_id?: string | null
  // What an option's underlying traded at when its Open was filled
  underlying?: number | null
  // The prices of the underlying its stop and its target were at then, null for one it had not
  underlying_stop?: number | null
  underlying_target?: number | null
}

// executed: when the execution that made or grew the mark happened, Unix seconds
export type FillMarkMessage = { type: 'fill_mark'; mark: FillMark; executed: number }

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

/** The marks of the shares of a ticker, of a continuous future or of an option contract, as a chart of it shows: a stock and a future of one symbol (ES) don't share them. */
export function marksOf(marks: readonly FillMark[], target: MarkTarget): FillMark[] {
  if (target.kind === 'contract') return marks.filter((mark) => mark.con_id === target.conId)
  // A continuous future's are every month's, each on the candles of when it was the front
  const future = isContinuous(target.symbol)
  return marks.filter((mark) =>
    future
      ? mark.sec_type === 'FUT' && mark.symbol === rootOf(target.symbol)
      : mark.sec_type !== 'OPT' && mark.sec_type !== 'FUT' && mark.symbol === target.symbol,
  )
}

/** `+100` for a purchase, `-50` for a sale; fractions as they are. */
export function markText(mark: FillMark): string {
  const shares = Number.isInteger(mark.shares) ? String(mark.shares) : String(+mark.shares.toFixed(4))
  return `${mark.action === 'BUY' ? '+' : '-'}${shares}`
}

/**
 * The candles of a ticker chart with those born after it loaded, which only the
 * chart drew: without them, a mark of one falls on the last candle loaded. The
 * same list when there are none.
 */
export function withOpened(candles: readonly Candle[], opened: readonly Candle[]): readonly Candle[] {
  const last = candles.at(-1)?.time ?? -Infinity
  const newer = opened.filter((candle) => candle.time > last)
  return newer.length ? [...candles, ...newer] : candles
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

// How many candles back the prices a new entry position is sized by are taken from
const ENTRY_VIEW_CANDLES = 100

/**
 * The id of the position drawn at a mark's entry: the same each time, so it's
 * drawn once, and a UUID, which is what the backend keeps drawings under (four
 * 32-bit hashes of the mark's id, laid out as one).
 */
export function entryPositionId(mark: FillMark): string {
  const words = [0x9e3779b1, 0x85ebca6b, 0xc2b2ae35, 0x27d4eb2f].map((seed) => {
    let h = seed
    for (let i = 0; i < mark.id.length; i++) h = Math.imul(h ^ mark.id.charCodeAt(i), 0x01000193) >>> 0
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0
    return (h ^ (h >>> 13)) >>> 0
  })
  const hex = words.map((w) => w.toString(16).padStart(8, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${'89ab'[parseInt(hex[16], 16) % 4]}${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}

/**
 * The position to draw on the underlying's chart where an option's order
 * entered: long for a call bought, short for a put bought, from the instant of
 * the fill (drawn on the candle it falls in), its entry what the underlying
 * traded at then, the option's price being its premium. Without that, the close
 * of the candle of the fill, if it is among the candles. Its stop and target are
 * the order's then, prices of the underlying (`atLevels`); with no such stop it is
 * sized like a drawn one, by the prices of the last candles to the entry's. Null for shares, which
 * draw none, a mark that doesn't open, one entered from a drawing (already on the
 * chart), one an option's side makes no sense of,
 * one before the candles, or one with no price to enter at.
 */
export function entryPosition(
  mark: FillMark,
  candles: readonly Candle[],
  interval: Interval,
): Position | null {
  if (!mark.opens || mark.drawing_id || mark.sec_type !== 'OPT') return null
  if (mark.action !== 'BUY' || (mark.right !== 'C' && mark.right !== 'P')) return null
  const kind: Position['kind'] = mark.right === 'C' ? 'long' : 'short'
  const candle = candleAt(candles, mark.time)
  if (candle === null) return null
  // The candles loaded stop at the load: one before the fill's says nothing of its price
  const own = mark.time < candleEnd(candle.time, interval) ? candle.close : null
  const price = mark.underlying ?? own
  if (price === null) return null
  const around = candles.slice(-ENTRY_VIEW_CANDLES)
  const low = Math.min(...around.map((c) => c.low), price)
  const high = Math.max(...around.map((c) => c.high), price)
  const view = { low, high, interval: intervalSeconds(interval) }
  return { ...atLevels(newPosition(entryPositionId(mark), kind, { time: mark.time, price }, view), mark), onCandle: true }
}

// The position with its order's stop and target. With no target, or one the entry is already past, it goes as many
// stop distances away as a drawn one's. With no stop, or one the entry is already past, the position is left as it was
function atLevels(position: Position, { underlying_stop: stop, underlying_target: target }: FillMark): Position {
  const { kind, entry } = position
  const up = kind === 'long' ? 1 : -1
  if (stop == null || (entry - stop) * up <= 0) return position
  const wins = target != null && (target - entry) * up > 0
  return { ...position, stop, target: wins ? target : roundPrice(entry + POSITION_REWARD * (entry - stop)) }
}
