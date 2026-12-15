// The liquidity model, pure: which groups of trades are bubbles, how big, and
// where, and what a bubble says (docs/SPEC.md §8.2)
import { clockET } from './time.ts'
import type { Group } from './types.ts'

export type { Group, Side } from './types.ts'

// What a bubble is of: a side, or off exchange (also a trade with no side)
export type BubbleKind = 'buy' | 'sell' | 'mid' | 'off'

// Each kind by name, as the tooltip and the liquidity menu say it
export const BUBBLE_KINDS: Record<BubbleKind, string> = {
  buy: 'buy',
  sell: 'sell',
  mid: 'between bid and ask',
  off: 'off exchange',
}

// A group is a bubble from this percentile of the session's volumes up, unless
// another is chosen, and only with at least this many groups to take it from
export const THRESHOLD_PERCENTILE = 0.99
const MIN_GROUPS = 200

// The radius, in pixels, of the session's largest group, and the least of any
const MAX_RADIUS = 24
const MIN_RADIUS = 3

/** What a group's bubble is of: off exchange, or its side. */
export function bubbleKind(group: Group): BubbleKind {
  return group.venue === 'off' || group.side === null ? 'off' : group.side
}

/**
 * The volume from which a group is a bubble: the 99th percentile (or the one
 * given) of the volumes of the session's groups, on and off exchange,
 * interpolated; null with fewer than 200 groups (no bubbles yet).
 */
export function bubbleThreshold(
  groups: readonly Group[],
  percentile = THRESHOLD_PERCENTILE,
): number | null {
  if (groups.length < MIN_GROUPS) return null
  const volumes = groups.map((group) => group.volume).sort((a, b) => a - b)
  const rank = percentile * (volumes.length - 1)
  const below = Math.floor(rank)
  const above = Math.min(below + 1, volumes.length - 1)
  return volumes[below] + (volumes[above] - volumes[below]) * (rank - below)
}

// The bubbles to draw, and the session's largest volume they're sized by
export type Bubbles = { groups: readonly Group[]; maxVolume: number }

/**
 * The bubbles of the session's groups, the large ones first so a small one
 * isn't covered: those of the kinds on at or over the threshold of all the
 * groups (percentile), so turning a kind off changes no other bubble, nor
 * the sizes, which are by the largest of all.
 */
export function visibleBubbles(
  groups: readonly Group[],
  { percentile, kinds }: { percentile: number; kinds: Record<BubbleKind, boolean> },
): Bubbles {
  const threshold = bubbleThreshold(groups, percentile)
  const maxVolume = groups.reduce((most, group) => Math.max(most, group.volume), 0)
  if (threshold === null) return { groups: [], maxVolume }
  const shown = groups
    .filter((group) => group.volume >= threshold && kinds[bubbleKind(group)])
    .sort((a, b) => b.volume - a.volume)
  return { groups: shown, maxVolume }
}

/**
 * A bubble's radius in pixels: its area is proportional to its volume, the
 * session's largest group (maxVolume) having 24 px, and none less than 3.
 */
export function bubbleRadius(volume: number, maxVolume: number): number {
  return Math.max(MIN_RADIUS, MAX_RADIUS * Math.sqrt(volume / maxVolume))
}

// When a chart's candles are, in Unix seconds
export type CandleTimes = {
  // Their starts, in order
  times: readonly number[]
  // When each ends (candleEnd): a session's first may be shorter than the interval
  ends: readonly number[]
  // The interval in seconds: the length of the candles before and after them
  interval: number
}

// The candles' time axis as the chart has it
export type TimeAxis = CandleTimes & {
  // The distance in pixels between candles
  barSpacing: number
  // The x of a candle by its start time, null if it's not on the chart
  xOf: (candleTime: number) => number | null
}

/**
 * The x of an instant, in Unix seconds: its candle's, plus the share of the
 * candle gone by it of the space between candles. An instant after the last
 * candle ends, which hasn't come yet, falls in the candle in progress. One
 * in a gap between candles (a candle missing, or a session's close) is put at
 * the end of the candle before the gap, where the chart's next bar is: the
 * chart spaces bars by index, with no room for the gap. None before the first
 * candle.
 */
export function timeX(time: number, axis: TimeAxis): number | null {
  const { times, ends } = axis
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
  const x = axis.xOf(start)
  if (x === null) return null
  return x + Math.min(elapsed / (ends[index] - start), 1) * axis.barSpacing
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

/**
 * The samples recorded (from REST) plus the live ones (from the WebSocket)
 * that aren't among them: those of the same time are the same sample. In
 * time order. With no live ones, the recorded array itself.
 */
export function mergeSamples(recorded: Sample[], live: Sample[]): Sample[] {
  if (live.length === 0) return recorded
  const seen = new Set(recorded.map((sample) => sample.time))
  const merged = [...recorded]
  let sorted = true
  for (const sample of live) {
    if (seen.has(sample.time)) continue
    seen.add(sample.time)
    if (merged.length > 0 && merged[merged.length - 1].time > sample.time) sorted = false
    merged.push(sample)
  }
  return sorted ? merged : merged.sort((a, b) => a.time - b.time)
}


const shares = new Intl.NumberFormat('en-US', { useGrouping: 'always' })
const price = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const millions = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/**
 * What a bubble's tooltip says, a line each: when and which side, its shares
 * and price, and its dollars and trades.
 */
export function bubbleTooltip(group: Group): [string, string, string] {
  const side = BUBBLE_KINDS[bubbleKind(group)]
  const dollars = (group.volume * group.price) / 1e6
  const trades = group.prints === 1 ? '1 trade' : `${shares.format(group.prints)} trades`
  return [
    `${clockET(group.time)} ET · ${side}`,
    `${shares.format(group.volume)} shares at ${price.format(group.price)}`,
    `$${millions.format(dollars)}M · ${trades}`,
  ]
}

/** A volume bar's tooltip: its candle's time, its volume and, if known, its RVOL. */
export function volumeTooltip(time: number, volume: number, rvol?: number): string[] {
  const lines = [`${clockET(time)} ET`, `Volume ${shares.format(volume)}`]
  if (rvol !== undefined) lines.push(`RVOL ${rvol.toFixed(1)}×`)
  return lines
}

import type { BookSample as Sample } from './types.ts'

// A sample of the book: its time in Unix seconds and its levels, as [price,
// size], best first
export type { Sample }

// What the heatmap needs of the chart
export type HeatView = {
  // The x of an instant in Unix seconds, null where the chart has none
  xOf: (time: number) => number | null
  // The y of a price, null where the chart has none
  yOf: (price: number) => number | null
  // The candles' rectangle, without the bars' strip, in pixels
  area: { left: number; top: number; right: number; bottom: number }
  // The seconds between samples, which give a cell its width
  sampleSeconds: number
}

// A cell of the map, in pixels, painted with heatColor(intensity)
export type HeatCell = { x: number; y: number; w: number; h: number; intensity: number }

// A cell is this high, and never narrower, in pixels
const CELL_HEIGHT = 2
const MIN_CELL_WIDTH = 2
// The intensity is the value over this percentile of the cells on screen, and
// under this one, unless another is chosen, nothing is painted
const SCALE_PERCENTILE = 0.98
export const MIN_INTENSITY = 0.1

/**
 * The cells of the liquidity map for what is on screen. A cell is a column,
 * as wide as a sample, by a row of 2 px: its value is the size of the levels
 * (bids and asks) in its row, the mean of the samples of its column. Its
 * intensity is that over the 98th percentile of the cells on screen, at most
 * 1; under 0.1 (or minIntensity) it is not painted. Nothing outside the
 * candles' area.
 */
export function heatmap(
  samples: readonly Sample[],
  view: HeatView,
  minIntensity = MIN_INTENSITY,
): HeatCell[] {
  const { xOf, yOf, area } = view
  // The column width, from the first sample the chart has an x for
  let width = MIN_CELL_WIDTH
  for (const { time } of samples) {
    const from = xOf(time)
    const to = xOf(time + view.sampleSeconds)
    if (from !== null && to !== null) {
      width = Math.max(MIN_CELL_WIDTH, Math.abs(to - from))
      break
    }
  }

  // The size of each row of each column, and how many samples a column has
  const sums = new Map<number, Map<number, number>>()
  const counts = new Map<number, number>()
  for (const sample of samples) {
    const x = xOf(sample.time)
    if (x === null) continue
    const column = Math.floor(x / width)
    if (column * width + width <= area.left || column * width >= area.right) continue
    counts.set(column, (counts.get(column) ?? 0) + 1)
    const rows = sums.get(column) ?? new Map<number, number>()
    sums.set(column, rows)
    for (const [price, size] of [...sample.bids, ...sample.asks]) {
      const y = yOf(price)
      if (y === null) continue
      const row = Math.floor(y / CELL_HEIGHT) * CELL_HEIGHT
      if (row + CELL_HEIGHT <= area.top || row >= area.bottom) continue
      rows.set(row, (rows.get(row) ?? 0) + size)
    }
  }

  const cells: { x: number; y: number; w: number; h: number; value: number }[] = []
  for (const [column, rows] of sums) {
    const left = Math.max(column * width, area.left)
    const right = Math.min(column * width + width, area.right)
    for (const [row, total] of rows) {
      const top = Math.max(row, area.top)
      const bottom = Math.min(row + CELL_HEIGHT, area.bottom)
      cells.push({ x: left, y: top, w: right - left, h: bottom - top, value: total / counts.get(column)! })
    }
  }
  if (cells.length === 0) return []

  const scale = percentile(
    cells.map((cell) => cell.value),
    SCALE_PERCENTILE,
  )
  return cells
    .map(({ value, ...cell }) => ({ ...cell, intensity: Math.min(1, value / scale) }))
    .filter((cell) => cell.intensity >= minIntensity)
}

// A wall of the liquidity map: a price with size held in the book
export type Wall = {
  price: number
  // From its first sample to the end of its last, in Unix seconds
  start: number
  end: number
  // Its mean size over the scale, at most 1
  intensity: number
  // Its size in its last sample, in shares
  size: number
  // Still in the book: its last sample at most MAX_GAP_SECONDS before the last of all
  alive: boolean
}

// A wall goes on through a gap of up to this many seconds without its size
export const MAX_GAP_SECONDS = 20

// What a wall is: its size from floor times the scale, held minSeconds at least
export type WallOptions = { floor: number; minSeconds: number }

// Unless others are chosen: from 0.6 of the scale (yellow on), held a minute
export const WALL_OPTIONS: WallOptions = { floor: 0.6, minSeconds: 60 }

/**
 * The walls of these samples: the prices whose size (their
 * levels, bids and asks, summed) is at least floor times the 98th percentile
 * of the sizes of every price of every sample, in samples at most
 * MAX_GAP_SECONDS apart, from the first to the last at least minSeconds. The
 * scale is the samples', not the screen's, so a wall is the same at any zoom.
 * Dimmest first, so the brightest are drawn over them. Worked out once for
 * the same array and options: the heatmap and the alerts share it.
 */
export function walls(samples: readonly Sample[], options: WallOptions): readonly Wall[] {
  const done = worked.get(samples) ?? new Map<string, readonly Wall[]>()
  worked.set(samples, done)
  const key = `${options.floor}|${options.minSeconds}`
  const found = done.get(key) ?? findWalls(samples, options)
  done.set(key, found)
  return found
}

// The walls already worked out of each array of samples, by their options
const worked = new WeakMap<readonly Sample[], Map<string, readonly Wall[]>>()

function findWalls(samples: readonly Sample[], { floor, minSeconds }: WallOptions): Wall[] {
  if (samples.length === 0) return []
  // Each sample's size at each price
  const sized = samples.map(({ time, bids, asks }) => {
    const sizes = new Map<number, number>()
    for (const [price, size] of [...bids, ...asks]) sizes.set(price, (sizes.get(price) ?? 0) + size)
    return { time, sizes }
  })
  const scale = percentile(
    sized.flatMap(({ sizes }) => [...sizes.values()]),
    SCALE_PERCENTILE,
  )
  if (!(scale > 0)) return []
  const threshold = floor * scale
  const sampleLength = sampleSeconds(samples)
  const lastTime = samples[samples.length - 1].time

  // The wall each price may be holding: its first and last samples, the sum
  // and count of its sizes, and its last size
  type Holding = { start: number; last: number; total: number; count: number; size: number }
  const holding = new Map<number, Holding>()
  const held: Wall[] = []
  // A wall that ends is kept if it was held long enough
  const end = (price: number, wall: Holding) => {
    if (wall.last - wall.start < minSeconds) return
    held.push({
      price,
      start: wall.start,
      end: wall.last + sampleLength,
      intensity: Math.min(1, wall.total / wall.count / scale),
      size: wall.size,
      alive: lastTime - wall.last <= MAX_GAP_SECONDS,
    })
  }
  for (const { time, sizes } of sized) {
    for (const [price, size] of sizes) {
      if (size < threshold) continue
      const wall = holding.get(price)
      if (wall && time - wall.last <= MAX_GAP_SECONDS) {
        Object.assign(wall, { last: time, total: wall.total + size, count: wall.count + 1, size })
      } else {
        if (wall) end(price, wall)
        holding.set(price, { start: time, last: time, total: size, count: 1, size })
      }
    }
  }
  for (const [price, wall] of holding) end(price, wall)
  return held.sort((a, b) => a.intensity - b.intensity)
}

/**
 * A wall's size, short, for its label: the shares under a thousand (850),
 * then thousands and millions, with a decimal under ten (1.2k, 12k, 1.2M).
 */
export function wallSize(size: number): string {
  // Rounded as it is said, so what rounds up to a thousand goes to the next unit
  const short = (value: number) => (value < 10 ? Number(value.toFixed(1)) : Math.round(value))
  if (Math.round(size) < 1e3) return String(Math.round(size))
  if (short(size / 1e3) < 1e3) return `${short(size / 1e3)}k`
  return `${short(size / 1e6)}M`
}

// The backend's LIQ_SAMPLE_SECONDS default, until two samples say otherwise
const DEFAULT_SAMPLE_SECONDS = 2

/**
 * The seconds between samples: the median gap between each and the next, so
 * the holes where IB sent none don't count. 2 with fewer than two samples.
 */
export function sampleSeconds(samples: readonly Sample[]): number {
  if (samples.length < 2) return DEFAULT_SAMPLE_SECONDS
  const gaps = samples.slice(1).map((sample, i) => sample.time - samples[i].time)
  gaps.sort((a, b) => a - b)
  return gaps[gaps.length >> 1]
}

// The p-th (0 to 1) percentile of values, interpolated; sorted as a typed
// array, a few times quicker over a session's sizes
function percentile(values: readonly number[], p: number): number {
  const sorted = Float64Array.from(values).sort()
  const rank = p * (sorted.length - 1)
  const below = Math.floor(rank)
  const above = Math.min(below + 1, sorted.length - 1)
  return sorted[below] + (sorted[above] - sorted[below]) * (rank - below)
}

/** A ramp: stops of [r, g, b, alpha], from the faintest intensity to the strongest. */
export type Ramp = readonly (readonly number[])[]

/**
 * The color of a cell of this intensity (0 to 1) on a theme's ramp, as a CSS
 * rgba().
 */
export function heatColor(intensity: number, ramp: Ramp): string {
  const at = Math.min(1, Math.max(0, intensity)) * (ramp.length - 1)
  const index = Math.min(Math.floor(at), ramp.length - 2)
  const share = at - index
  const [r, g, b, a] = ramp[index].map((from, i) => from + (ramp[index + 1][i] - from) * share)
  return `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${Math.round(a * 1000) / 1000})`
}
