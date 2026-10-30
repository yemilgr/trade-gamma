// The drawings' model (spec 15), pure: what the user draws over a ticker's
// chart, anchored to prices and instants, so it follows the zoom and scroll
// and is the same at every interval

import { timeX, type TimeAxis } from './liquidity.ts'

// The smallest price step: prices are kept to it
export const TICK = 0.01
// Ticks to the dollar: dividing by it leaves no float residue (0.35, not
// 0.35000000000000003 as 35 × 0.01 is)
const TICKS_PER_UNIT = Math.round(1 / TICK)

// A point a drawing is anchored to: an instant (Unix seconds, whole) and a
// price (to the tick)
export type Point = { time: number; price: number }

// A line at one price, across the whole chart
export type HorizontalLine = { id: string; kind: 'hline'; price: number }

// A segment between two points, as drawn: the first where it was begun
export type TrendLine = { id: string; kind: 'trend'; points: [Point, Point] }

// A plan drawn, not an order: its entry, stop and target (prices) from
// its start to its end (instants). A long one's target is above its entry,
// its stop below; a short one's the other way round
export type Position = {
  id: string
  kind: 'long' | 'short'
  entry: number
  stop: number
  target: number
  start: number
  end: number
}

// Every kind of drawing; each is told apart by its kind
export type Drawing = HorizontalLine | TrendLine | Position

// The drawing tool on: the cursor, which draws nothing, or a kind to draw
export type Tool = 'cursor' | Drawing['kind']

// The part of a drawing grabbed: its body moves all of it, a trend line's
// ends (point1, point2) each its point, a position's entry, stop, target and
// end each its own
export type Handle = 'body' | 'point1' | 'point2' | 'entry' | 'stop' | 'target' | 'end'

// A point of the chart: an instant (Unix seconds; null where no candle
// places one) and a price
export type Anchor = { time: number | null; price: number }

/**
 * The x of an instant, in Unix seconds: inside the candles, timeX's (its
 * candle's plus the share of it gone by; in a gap between candles, the end of
 * the one before it). Past the last candle and before the first, extrapolated
 * over candles of the interval, the chart's space between bars each, with no
 * end: a drawing reaches the future, and one of today shows in a past session.
 * None with no candles.
 */
export function drawingX(time: number, axis: TimeAxis): number | null {
  const { times, interval, barSpacing } = axis
  if (times.length === 0) return null
  const edge = time < times[0] ? times[0] : time >= times.at(-1)! ? times.at(-1)! : null
  if (edge === null) return timeX(time, axis)
  const x = axis.xOf(edge)
  return x === null ? null : x + ((time - edge) / interval) * barSpacing
}

/**
 * The instant at an x, drawingX's inverse: a candle's start plus the share
 * of it the x is into it, so an x past the last candle is an instant to come.
 * The chart spaces its bars evenly by index, so the first candle's x places
 * them all. None with no candles.
 */
export function drawingTime(x: number, axis: TimeAxis): number | null {
  const { times, interval, barSpacing } = axis
  if (times.length === 0) return null
  const firstX = axis.xOf(times[0])
  if (firstX === null) return null
  const bars = (x - firstX) / barSpacing
  if (bars < 0) return times[0] + bars * interval
  const index = Math.min(Math.floor(bars), times.length - 1)
  return times[index] + (bars - index) * interval
}

/** A price to the tick. */
export function roundPrice(price: number): number {
  return Math.round(price * TICKS_PER_UNIT) / TICKS_PER_UNIT
}

/** A point to the second and the tick. */
function roundPoint({ time, price }: Point): Point {
  return { time: Math.round(time), price: roundPrice(price) }
}

/** A horizontal line at the price clicked, to the tick, with the id given. */
export function newHorizontalLine(id: string, price: number): HorizontalLine {
  return { id, kind: 'hline', price: roundPrice(price) }
}

/** A trend line from the first point to the second, to the second and the tick, with the id given. */
export function newTrendLine(id: string, first: Point, second: Point): TrendLine {
  return { id, kind: 'trend', points: [roundPoint(first), roundPoint(second)] }
}

// What a new position is made in proportion to: the prices on screen, from
// the lowest to the highest, and the candles' length in seconds
export type PositionView = { low: number; high: number; interval: number }

// A new position's stop is this share of the prices on screen from its
// entry, its target twice as far (R:R 2), and it's this many candles wide
const POSITION_RISK = 0.1
const POSITION_REWARD = 2
const POSITION_CANDLES = 20

/**
 * A position with its entry and start where clicked, its stop a tenth of the
 * prices on screen from the entry (below a long one's, above a short one's;
 * a cent at least) and its target twice as far the other way, 20 candles
 * wide: in proportion to the ticker and the zoom. To the second and the
 * tick, its R:R 2 still; with the id given.
 */
export function newPosition(
  id: string,
  kind: Position['kind'],
  at: Point,
  { low, high, interval }: PositionView,
): Position {
  const { time, price: entry } = roundPoint(at)
  const risk = Math.max(roundPrice((high - low) * POSITION_RISK), TICK)
  // Up for a long one, down for a short one
  const up = kind === 'long' ? 1 : -1
  return {
    id,
    kind,
    entry,
    stop: roundPrice(entry - up * risk),
    target: roundPrice(entry + up * POSITION_REWARD * risk),
    start: time,
    end: time + POSITION_CANDLES * interval,
  }
}

// Prices, their differences, percentages and the R:R, to two decimals in en-US
const twoDecimals = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

// A position's labels: in its target's box, its stop's, and at its entry
export type PositionLabels = { target: string; stop: string; rr: string }

/** A price's difference from the entry, signed (a true minus) and in % of the entry, unsigned. */
function fromEntry(price: number, entry: number): string {
  const difference = roundPrice(price - entry)
  const sign = difference < 0 ? '−' : '+'
  const percent = (Math.abs(difference) / entry) * 100
  return `${sign}${twoDecimals.format(Math.abs(difference))} (${twoDecimals.format(percent)}%)`
}

/**
 * What a position's labels say: its target and its stop, each with how far it
 * is from the entry in dollars and in % of the entry (`Target 765.93 · +2.40
 * (0.31%)`, `Stop 762.33 · −1.20 (0.16%)`), and its R:R, the target's
 * distance over the stop's (`R:R 2.00`).
 */
export function positionLabels({ entry, stop, target }: Position): PositionLabels {
  const rr = Math.abs(target - entry) / Math.abs(entry - stop)
  return {
    target: `Target ${twoDecimals.format(target)} · ${fromEntry(target, entry)}`,
    stop: `Stop ${twoDecimals.format(stop)} · ${fromEntry(stop, entry)}`,
    rr: `R:R ${twoDecimals.format(rr)}`,
  }
}

// How far, in pixels, from a line or a handle the pointer grabs it
export const GRAB_PIXELS = 5

// Where drawings are on screen, in CSS pixels from the pane's top left: a
// price's y (null off the scale), an instant's x (null with no candles to
// place it: drawingX), and the right edge of the candles, the bars' strip
// beyond it
export type DrawingCoords = {
  priceY: (price: number) => number | null
  timeX: (time: number) => number | null
  reach: number
}

// A drawing under the pointer, and the part of it there
export type Hit = { drawing: Drawing; handle: Handle }

/** The part of a drawing at a point, if the point is on it. */
function hitOf(drawing: Drawing, x: number, y: number, coords: DrawingCoords): Hit | null {
  if (x > coords.reach) return null
  switch (drawing.kind) {
    case 'hline': {
      const lineY = coords.priceY(drawing.price)
      if (lineY === null || Math.abs(y - lineY) > GRAB_PIXELS) return null
      return { drawing, handle: 'body' }
    }
    case 'trend': {
      const ends = trendPixels(drawing, coords)
      if (!ends) return null
      const [first, second] = ends
      // Its ends before its body, which reaches them
      if (Math.hypot(x - first.x, y - first.y) <= GRAB_PIXELS) return { drawing, handle: 'point1' }
      if (Math.hypot(x - second.x, y - second.y) <= GRAB_PIXELS) return { drawing, handle: 'point2' }
      return segmentDistance({ x, y }, first, second) <= GRAB_PIXELS ? { drawing, handle: 'body' } : null
    }
    case 'long':
    case 'short': {
      const pixels = positionPixels(drawing, coords)
      if (!pixels) return null
      // Its handles before its body, which reaches them
      for (const [handle, at] of positionHandles(pixels)) {
        if (Math.hypot(x - at.x, y - at.y) <= GRAB_PIXELS) return { drawing, handle }
      }
      const top = Math.min(pixels.stopY, pixels.targetY)
      const bottom = Math.max(pixels.stopY, pixels.targetY)
      const inside = x >= pixels.left && x <= pixels.right && y >= top && y <= bottom
      return inside ? { drawing, handle: 'body' } : null
    }
  }
}

/** Where a trend line's ends are on screen, in CSS pixels; null with no candles to place them, or a price off the scale. */
export function trendPixels({ points }: TrendLine, coords: DrawingCoords): [Pixel, Pixel] | null {
  const [first, second] = points.map(({ time, price }) => {
    const x = coords.timeX(time)
    const y = coords.priceY(price)
    return x === null || y === null ? null : { x, y }
  })
  return first && second ? [first, second] : null
}

// Where a position is on screen, in CSS pixels: its start's x and its
// end's, and its entry's, stop's and target's y
export type PositionPixels = {
  left: number
  right: number
  entryY: number
  stopY: number
  targetY: number
}

/** Where a position is on screen; null with no candles to place it, or a price off the scale. */
export function positionPixels(position: Position, coords: DrawingCoords): PositionPixels | null {
  const left = coords.timeX(position.start)
  const right = coords.timeX(position.end)
  const entryY = coords.priceY(position.entry)
  const stopY = coords.priceY(position.stop)
  const targetY = coords.priceY(position.target)
  if (left === null || right === null || entryY === null || stopY === null || targetY === null) return null
  return { left, right, entryY, stopY, targetY }
}

/**
 * A position's handles, where they are: its entry, stop and target on its
 * left edge, each at its price, and its end on its right edge at the entry's.
 */
export function positionHandles({ left, right, entryY, stopY, targetY }: PositionPixels): [Handle, Pixel][] {
  return [
    ['entry', { x: left, y: entryY }],
    ['stop', { x: left, y: stopY }],
    ['target', { x: left, y: targetY }],
    ['end', { x: right, y: entryY }],
  ]
}

// A point of the pane, in CSS pixels from its top left
export type Pixel = { x: number; y: number }

/** How far a point is from the segment between a and b: from its nearest end, past them. */
function segmentDistance(point: Pixel, a: Pixel, b: Pixel): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const length = dx * dx + dy * dy
  // How far along the segment the point's foot is, from a (0) to b (1)
  const along =
    length === 0 ? 0 : Math.min(Math.max(((point.x - a.x) * dx + (point.y - a.y) * dy) / length, 0), 1)
  return Math.hypot(point.x - (a.x + along * dx), point.y - (a.y + along * dy))
}

/**
 * The drawing at a point of the pane, and the part of it there: the one
 * selected first, then the others from the one drawn on top (the last).
 */
export function drawingAt(
  drawings: readonly Drawing[],
  x: number,
  y: number,
  coords: DrawingCoords,
  selectedId: string | null,
): Hit | null {
  const selected = drawings.find((drawing) => drawing.id === selectedId)
  const order = [...(selected ? [selected] : []), ...drawings.toReversed()]
  for (const drawing of order) {
    const hit = hitOf(drawing, x, y, coords)
    if (hit) return hit
  }
  return null
}

/**
 * A point moved as far as the pointer did from from to to: its price by the
 * prices' difference, its instant by the candles between them (their x's
 * difference), so a point moved across a gap between sessions lands as many
 * candles on, not as many seconds. With no candles, its instant stays.
 */
function movePoint(point: Point, from: Anchor, to: Anchor, axis: TimeAxis): Point {
  const price = point.price + to.price - from.price
  const fromX = from.time === null ? null : drawingX(from.time, axis)
  const toX = to.time === null ? null : drawingX(to.time, axis)
  const x = drawingX(point.time, axis)
  const time = fromX === null || toX === null || x === null ? null : drawingTime(x + toX - fromX, axis)
  return roundPoint({ time: time ?? point.time, price })
}

/**
 * The drawing as it is with the handle grabbed at from dragged to, the
 * instants placed on the axis: what the handle moves moves as far as the
 * pointer did, so it doesn't jump to it. A horizontal line's body moves its
 * price; a trend line's ends each their point, its body both. A new drawing,
 * to the second and the tick; the one given is left as it was.
 */
export function drag(
  drawing: Drawing,
  handle: Handle,
  from: Anchor,
  to: Anchor,
  axis: TimeAxis,
): Drawing {
  switch (drawing.kind) {
    case 'hline':
      return { ...drawing, price: roundPrice(drawing.price + to.price - from.price) }
    case 'trend': {
      const [first, second] = drawing.points
      const moved = (point: Point, grabbed: boolean) =>
        grabbed ? movePoint(point, from, to, axis) : point
      return {
        ...drawing,
        points: [
          moved(first, handle !== 'point2'),
          moved(second, handle !== 'point1'),
        ],
      }
    }
    case 'long':
    case 'short':
      return dragPosition(drawing, handle, from, to, axis)
  }
}

/** A price kept from lowest to highest, to the tick. */
function between(price: number, lowest: number, highest: number): number {
  return roundPrice(Math.min(Math.max(price, lowest), highest))
}

/**
 * A position with a handle dragged: its entry moves the entry's price and
 * the start, its stop and its target each their price, its end the end, its
 * body all of it. No price crosses the entry (a long one's stop stays a tick
 * below it at least, its target a tick above; a short one's the other way
 * round, and the entry between them), and the end stays a candle after the
 * start at least, or as far as it was if that's less (one drawn at a finer
 * interval), so grabbing it doesn't make it jump wider.
 */
function dragPosition(position: Position, handle: Handle, from: Anchor, to: Anchor, axis: TimeAxis): Position {
  const { entry, stop, target, start, end } = position
  const move = (point: Point) => movePoint(point, from, to, axis)
  const shift = (price: number) => price + to.price - from.price
  // The least it can be wide, from its start to its end
  const least = Math.min(axis.interval, end - start)
  // Up for a long one, down for a short one: where the target is
  const up = position.kind === 'long' ? 1 : -1
  switch (handle) {
    case 'entry': {
      const moved = move({ time: start, price: entry })
      return {
        ...position,
        entry: between(moved.price, Math.min(stop, target) + TICK, Math.max(stop, target) - TICK),
        start: Math.min(moved.time, end - least),
      }
    }
    case 'stop': {
      const price = shift(stop)
      return {
        ...position,
        stop: up > 0 ? between(price, -Infinity, entry - TICK) : between(price, entry + TICK, Infinity),
      }
    }
    case 'target': {
      const price = shift(target)
      return {
        ...position,
        target: up > 0 ? between(price, entry + TICK, Infinity) : between(price, -Infinity, entry - TICK),
      }
    }
    case 'end':
      return { ...position, end: Math.max(move({ time: end, price: entry }).time, start + least) }
    default: {
      // Its body, or a part a position hasn't: all of it, as far as the pointer
      const first = move({ time: start, price: entry })
      return {
        ...position,
        entry: first.price,
        stop: roundPrice(shift(stop)),
        target: roundPrice(shift(target)),
        start: first.time,
        end: move({ time: end, price: entry }).time,
      }
    }
  }
}
