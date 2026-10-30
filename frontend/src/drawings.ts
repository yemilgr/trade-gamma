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

// Every kind of drawing; each is told apart by its kind
export type Drawing = HorizontalLine | TrendLine

// The drawing tool on: the cursor, which draws nothing, or a kind to draw
export type Tool = 'cursor' | Drawing['kind']

// The part of a drawing grabbed: its body moves all of it, a trend line's
// ends (point1, point2) each its point; positions will add their own
export type Handle = 'body' | 'point1' | 'point2'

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
      const [first, second] = drawing.points.map((point) => {
        const pointX = coords.timeX(point.time)
        const pointY = coords.priceY(point.price)
        return pointX === null || pointY === null ? null : { x: pointX, y: pointY }
      })
      if (!first || !second) return null
      // Its ends before its body, which reaches them
      if (Math.hypot(x - first.x, y - first.y) <= GRAB_PIXELS) return { drawing, handle: 'point1' }
      if (Math.hypot(x - second.x, y - second.y) <= GRAB_PIXELS) return { drawing, handle: 'point2' }
      return segmentDistance({ x, y }, first, second) <= GRAB_PIXELS ? { drawing, handle: 'body' } : null
    }
  }
}

type Pixel = { x: number; y: number }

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
  }
}
