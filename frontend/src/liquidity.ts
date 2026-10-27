// The liquidity model, pure: which groups of trades are bubbles, how big, and
// where, and what a bubble says (docs/SPEC.md §8.2)
import { clockET } from './time.ts'
import type { Group } from './types.ts'

export type { Group, Side } from './types.ts'

// A group is a bubble from this percentile of the session's volumes up, and
// only with at least this many groups to take it from
const THRESHOLD_PERCENTILE = 0.99
const MIN_GROUPS = 200

// The radius, in pixels, of the session's largest group, and the least of any
const MAX_RADIUS = 24
const MIN_RADIUS = 3

/**
 * The volume from which a group is a bubble: the 99th percentile of the
 * volumes of the session's groups, on and off exchange, interpolated; null
 * with fewer than 200 groups (no bubbles yet).
 */
export function bubbleThreshold(groups: readonly Group[]): number | null {
  if (groups.length < MIN_GROUPS) return null
  const volumes = groups.map((group) => group.volume).sort((a, b) => a - b)
  const rank = THRESHOLD_PERCENTILE * (volumes.length - 1)
  const below = Math.floor(rank)
  const above = Math.min(below + 1, volumes.length - 1)
  return volumes[below] + (volumes[above] - volumes[below]) * (rank - below)
}

/**
 * A bubble's radius in pixels: its area is proportional to its volume, the
 * session's largest group (maxVolume) having 24 px, and none less than 3.
 */
export function bubbleRadius(volume: number, maxVolume: number): number {
  return Math.max(MIN_RADIUS, MAX_RADIUS * Math.sqrt(volume / maxVolume))
}

// The candles' time axis as the chart has it
export type TimeAxis = {
  // The candles' start times in Unix seconds, in order
  times: readonly number[]
  // A candle's length in seconds
  interval: number
  // The distance in pixels between candles
  barSpacing: number
  // The x of a candle by its start time, null if it's not on the chart
  xOf: (candleTime: number) => number | null
}

/**
 * The x of an instant, in Unix seconds: its candle's, plus the share of the
 * candle gone by it of the space between candles. An instant after the last
 * candle ends, which hasn't come yet, falls in the candle in progress. None
 * before the first candle or in a gap between candles.
 */
export function timeX(time: number, axis: TimeAxis): number | null {
  const { times, interval } = axis
  // The last candle that started at or before it
  let low = 0
  let high = times.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (times[middle] <= time) low = middle + 1
    else high = middle
  }
  const index = low - 1
  if (index < 0) return null
  const start = times[index]
  const elapsed = time - start
  if (elapsed >= interval && index < times.length - 1) return null
  const x = axis.xOf(start)
  if (x === null) return null
  return x + Math.min(elapsed / interval, 1) * axis.barSpacing
}

/**
 * The groups recorded (from REST) plus the live ones (from the WebSocket)
 * that aren't among them: those of the same time, side and venue are the
 * same group. With no live ones, the recorded array itself.
 */
export function mergeGroups(recorded: Group[], live: Group[]): Group[] {
  if (live.length === 0) return recorded
  const key = (group: Group) => `${group.time}|${group.side}|${group.venue}`
  const seen = new Set(recorded.map(key))
  const merged = [...recorded]
  for (const group of live) {
    if (seen.has(key(group))) continue
    seen.add(key(group))
    merged.push(group)
  }
  return merged
}

const SIDES = { buy: 'compra', sell: 'venta', mid: 'entre bid y ask' }

const shares = new Intl.NumberFormat('es-ES', { useGrouping: 'always' })
const price = new Intl.NumberFormat('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const millions = new Intl.NumberFormat('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/**
 * What a bubble's tooltip says, a line each: when and which side, its shares
 * and price, and its dollars and trades.
 */
export function bubbleTooltip(group: Group): [string, string, string] {
  const side = group.venue === 'off' || group.side === null ? 'fuera de bolsa' : SIDES[group.side]
  const dollars = (group.volume * group.price) / 1e6
  const trades = group.prints === 1 ? '1 operación' : `${shares.format(group.prints)} operaciones`
  return [
    `${clockET(group.time)} ET · ${side}`,
    `${shares.format(group.volume)} acciones a ${price.format(group.price)}`,
    `${millions.format(dollars)} M$ · ${trades}`,
  ]
}
