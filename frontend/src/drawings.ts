// The drawings' model (spec 15), pure: what the user draws over a ticker's
// chart, anchored to prices and instants, so it follows the zoom and scroll
// and is the same at every interval

import { timeX, type CandleTimes, type TimeAxis } from './liquidity.ts'

// The smallest price step: prices are kept to it
export const TICK = 0.01
// Ticks to the dollar: dividing by it leaves no float residue (0.35, not
// 0.35000000000000003 as 35 × 0.01 is)
const TICKS_PER_UNIT = Math.round(1 / TICK)

// A point a drawing is anchored to: an instant (Unix seconds, whole) and a
// price (to the tick)
export type Point = { time: number; price: number }

// How a line, trend line or rectangle looks and whether it can be moved: a
// palette color (none is the theme's), a width in px (none is 1), a stroke
// (none is solid) and whether it's locked (none is not)
export type LineWidth = 1 | 2 | 3 | 4
export type LineStyle = 'solid' | 'dashed' | 'dotted'
export const LINE_WIDTHS: readonly LineWidth[] = [1, 2, 3, 4]
export const LINE_STYLES: readonly LineStyle[] = ['solid', 'dashed', 'dotted']
export type Style = { color?: string; width?: LineWidth; style?: LineStyle; locked?: boolean }

// A line at one price, across the whole chart
// (color: an id of the palette, drawingPalette.ts; none is the theme's)
export type HorizontalLine = { id: string; kind: 'hline'; price: number } & Style

// A segment between two points, as drawn: the first where it was begun
export type TrendLine = { id: string; kind: 'trend'; points: [Point, Point]; extended?: boolean } & Style

// A rectangle between two opposite corners, as drawn: the first where it was begun
export type Rectangle = { id: string; kind: 'rect'; points: [Point, Point]; extended?: boolean } & Style

// A plan drawn, not an order: its entry, stop and target (prices) from
// its start to its end (instants). A long one's target is above its entry,
// its stop below; a short one's the other way round
export type Position = {
  id: string
  kind: 'long' | 'short'
  locked?: boolean
  entry: number
  stop: number
  target: number
  start: number
  end: number
  // Placed by a fill: its start is the instant of it, drawn on the candle it
  // falls in rather than the share of the candle gone by then
  onCandle?: boolean
}

// Every kind of drawing; each is told apart by its kind
export type Drawing = HorizontalLine | TrendLine | Rectangle | Position

// The drawing tool on: the cursor, which draws nothing, a kind to draw, or
// the measure, which draws something that is never kept (not a Drawing)
export type Tool = 'cursor' | Drawing['kind'] | 'measure'

// The part of a drawing grabbed: its body moves all of it, a trend line's
// ends (point1, point2) each its point, a position's entry, stop, target and
// end each its own, a rectangle's corners (nw, ne, se, sw) and sides (n, e, s, w)
export type Handle =
  | 'body'
  | 'point1'
  | 'point2'
  | 'entry'
  | 'stop'
  | 'target'
  | 'end'
  | 'nw'
  | 'n'
  | 'ne'
  | 'e'
  | 'se'
  | 's'
  | 'sw'
  | 'w'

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
  const { times, ends, interval, barSpacing } = axis
  if (times.length === 0) return null
  const last = times.at(-1)!
  const end = ends.at(-1)!
  if (time >= times[0] && time < end) return timeX(time, axis)
  const x = axis.xOf(time < end ? times[0] : last)
  if (x === null) return null
  return x + (time < end ? (time - times[0]) / interval : 1 + (time - end) / interval) * barSpacing
}

/**
 * The start of the candle an instant falls in: past the last one and before
 * the first, by whole intervals from it; in a gap, the candle before it. The
 * instant itself with no candles.
 */
export function candleStart(time: number, { times, ends, interval }: CandleTimes): number {
  if (times.length === 0) return time
  const end = ends.at(-1)!
  const edge = time < times[0] ? times[0] : time >= end ? end : null
  if (edge !== null) return edge + Math.floor((time - edge) / interval) * interval
  return times.findLast((start) => start <= time)!
}

/**
 * The instant at an x, drawingX's inverse: a candle's start plus the share
 * of it the x is into it, so an x past the last candle is an instant to come.
 * The chart spaces its bars evenly by index, so the first candle's x places
 * them all. None with no candles.
 */
export function drawingTime(x: number, axis: TimeAxis): number | null {
  const { times, ends, interval, barSpacing } = axis
  if (times.length === 0) return null
  const firstX = axis.xOf(times[0])
  if (firstX === null) return null
  const bars = (x - firstX) / barSpacing
  if (bars < 0) return times[0] + bars * interval
  const index = Math.min(Math.floor(bars), times.length - 1)
  const into = bars - index
  return into < 1 ? times[index] + into * (ends[index] - times[index]) : ends[index] + (into - 1) * interval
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

/** A rectangle between two corners, to the second and the tick, with the id given. */
export function newRectangle(id: string, first: Point, second: Point): Rectangle {
  return { id, kind: 'rect', points: [roundPoint(first), roundPoint(second)] }
}

// What a new position is made in proportion to: the prices on screen, from
// the lowest to the highest, and the candles' length in seconds
export type PositionView = { low: number; high: number; interval: number }

// A new position's stop is this share of the prices on screen from its
// entry, its target twice as far (R:R 2), and it's this many candles wide
const POSITION_RISK = 0.1
export const POSITION_REWARD = 2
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

/** A price's difference from a base, signed (a true minus) and in % of the base, unsigned. */
function fromBase(price: number, base: number): string {
  const difference = roundPrice(price - base)
  const sign = difference < 0 ? '−' : '+'
  const percent = (Math.abs(difference) / base) * 100
  return `${sign}${twoDecimals.format(Math.abs(difference))} (${twoDecimals.format(percent)}%)`
}

/**
 * What a position's labels say: its target and its stop, each with how far it
 * is from the entry in dollars and in % of the entry, as TP (take profit) and
 * SL (stop loss): `TP 765.93 · +2.40 (0.31%)`, `SL 762.33 · −1.20 (0.16%)`;
 * and its R:R, the target's distance over the stop's (`R:R 2.00`).
 */
export function positionLabels({ entry, stop, target }: Position): PositionLabels {
  const rr = Math.abs(target - entry) / Math.abs(entry - stop)
  return {
    target: `TP ${twoDecimals.format(target)} · ${fromBase(target, entry)}`,
    stop: `SL ${twoDecimals.format(stop)} · ${fromBase(stop, entry)}`,
    rr: `R:R ${twoDecimals.format(rr)}`,
  }
}

// What the measure tool measures: from the first point to the second, as
// drawn. Never kept, so it has no id
export type Measure = { first: Point; second: Point }

// A measure's labels: its price change, and its candles and the time they take
export type MeasureLabels = { change: string; span: string }

/** A candle length's worth of seconds as hours and minutes: `1h 40m`, `2h`, `30m`. */
function duration(seconds: number): string {
  const minutes = Math.round(seconds / 60)
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return [hours > 0 ? `${hours}h` : '', rest > 0 || hours === 0 ? `${rest}m` : ''].filter(Boolean).join(' ')
}

/** How many candles lie between two instants on the axis, whole; 0 with no candles to place them. */
export function candlesBetween(first: number, second: number, axis: TimeAxis): number {
  const firstX = drawingX(first, axis)
  const secondX = drawingX(second, axis)
  if (firstX === null || secondX === null) return 0
  return Math.round(Math.abs(secondX - firstX) / axis.barSpacing)
}

/**
 * What a measure says: the second point's price over the first's in dollars
 * and in % of the first (`+2.40 (0.31%)`), and the candles between them with
 * the time they make (`20 bars · 1h 40m`). Counted in candles, as drags are,
 * so a gap between sessions counts none of its hours.
 */
export function measureLabels({ first, second }: Measure, axis: TimeAxis): MeasureLabels {
  const bars = candlesBetween(first.time, second.time, axis)
  return {
    change: fromBase(second.price, first.price),
    span: `${bars} ${bars === 1 ? 'bar' : 'bars'} · ${duration(bars * axis.interval)}`,
  }
}

// How far, in pixels, from a line or a handle the pointer grabs it
export const GRAB_PIXELS = 5

// Where drawings are on screen, in CSS pixels from the pane's top left: a
// price's y (null off the scale) and an instant's x (null with no candles to
// place it: drawingX)
export type DrawingCoords = {
  priceY: (price: number) => number | null
  timeX: (time: number) => number | null
  // The x of the candle an instant falls in
  candleX: (time: number) => number | null
  /** The pane's width in CSS pixels, which an extended rectangle spans. */
  width: number
}

// A drawing under the pointer, and the part of it there
export type Hit = { drawing: Drawing; handle: Handle }

/** The part of a drawing at a point, if the point is on it. */
function hitOf(drawing: Drawing, x: number, y: number, coords: DrawingCoords): Hit | null {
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
      const [from, to] = trendLinePixels(drawing, coords) ?? ends
      return segmentDistance({ x, y }, from, to) <= GRAB_PIXELS ? { drawing, handle: 'body' } : null
    }
    case 'rect': {
      const pixels = rectPixels(drawing, coords)
      if (!pixels) return null
      // Its handles before its body, which reaches them
      for (const [handle, at] of rectHandles(pixels, drawing.extended)) {
        if (Math.hypot(x - at.x, y - at.y) <= GRAB_PIXELS) return { drawing, handle }
      }
      const inside =
        x >= pixels.left - GRAB_PIXELS &&
        x <= pixels.right + GRAB_PIXELS &&
        y >= pixels.top - GRAB_PIXELS &&
        y <= pixels.bottom + GRAB_PIXELS
      return inside ? { drawing, handle: 'body' } : null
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

/**
 * What of a trend line is drawn: its ends, or, extended, the same line
 * carried on to both edges of the pane; a vertical one can't be, and stays
 * as it is.
 */
export function trendLinePixels(trend: TrendLine, coords: DrawingCoords): [Pixel, Pixel] | null {
  const ends = trendPixels(trend, coords)
  if (!ends || !trend.extended) return ends
  const [first, second] = ends
  if (first.x === second.x) return ends
  const slope = (second.y - first.y) / (second.x - first.x)
  const at = (x: number): Pixel => ({ x, y: first.y + (x - first.x) * slope })
  return [at(0), at(coords.width)]
}

// Where a rectangle is on screen, in CSS pixels
export type RectPixels = { left: number; right: number; top: number; bottom: number }

/** Where a rectangle is on screen, its corners in any order; null with no candles to place it, or a price off the scale. */
export function rectPixels({ points, extended }: Rectangle, coords: DrawingCoords): RectPixels | null {
  const xs = points.map(({ time }) => coords.timeX(time))
  const ys = points.map(({ price }) => coords.priceY(price))
  if (xs.includes(null) || ys.includes(null)) return null
  const [x1, x2] = xs as number[]
  const [y1, y2] = ys as number[]
  const top = Math.min(y1, y2)
  const bottom = Math.max(y1, y2)
  if (extended) return { left: 0, right: coords.width, top, bottom }
  return { left: Math.min(x1, x2), right: Math.max(x1, x2), top, bottom }
}

/** A rectangle or trend line double clicked: stretched across the pane, or back to its size; any other drawing as it is. */
export function toggleExtended(drawing: Drawing): Drawing {
  return drawing.kind === 'rect' || drawing.kind === 'trend' ? { ...drawing, extended: !drawing.extended } : drawing
}

// A drawing that can be styled: every one but a position
export type Styleable = HorizontalLine | TrendLine | Rectangle

export function isStyleable(drawing: Drawing): drawing is Styleable {
  return drawing.kind === 'hline' || drawing.kind === 'trend' || drawing.kind === 'rect'
}

/** A drawing that is locked: it can be selected, but not moved nor removed. */
export function isLocked(drawing: Drawing): boolean {
  return drawing.locked === true
}

// The value of a style's field set, or the field gone for its default
function withField<T extends Styleable, K extends keyof Style>(drawing: T, key: K, value: Style[K] | undefined): T {
  const next = { ...drawing }
  if (value === undefined) delete next[key]
  else next[key] = value as T[K]
  return next
}

/** A line, trend line or rectangle given a palette color (none: back to the theme's). */
export function setColor<T extends Styleable>(drawing: T, color: string | undefined): T {
  return withField(drawing, 'color', color)
}

/** Given a width (1, the default, is kept as none). */
export function setWidth<T extends Styleable>(drawing: T, width: LineWidth): T {
  return withField(drawing, 'width', width === 1 ? undefined : width)
}

/** Given a stroke (solid, the default, is kept as none). */
export function setStyle<T extends Styleable>(drawing: T, style: LineStyle): T {
  return withField(drawing, 'style', style === 'solid' ? undefined : style)
}

/** Locked, or unlocked if it was. */
export function toggleLocked<T extends Drawing>(drawing: T): T {
  const next = { ...drawing }
  if (next.locked) delete next.locked
  else next.locked = true
  return next
}

/** A line's width in px, and its dash in px (empty: solid), by its width. */
export function strokeOf(drawing: Styleable): { width: LineWidth; dash: number[] } {
  const width = drawing.width ?? 1
  const dash = drawing.style === 'dashed' ? [6 * width, 4 * width] : drawing.style === 'dotted' ? [width, 3 * width] : []
  return { width, dash }
}

/**
 * A copy of a drawing with a new id, a little way off so it can be told
 * from it (prices by a fraction of a percent, at least a tick; instants by
 * `later` seconds), and unlocked.
 */
export function duplicate(drawing: Drawing, id: string, later: number): Drawing {
  const shift = (price: number) => roundPrice(price + Math.max(TICK, price * 0.003))
  const copy = { ...drawing, id }
  delete copy.locked
  if (!isStyleable(copy)) {
    const offset = shift(copy.entry) - copy.entry
    return {
      ...copy,
      entry: roundPrice(copy.entry + offset),
      stop: roundPrice(copy.stop + offset),
      target: roundPrice(copy.target + offset),
      start: copy.start + later,
      end: copy.end + later,
    }
  }
  if (copy.kind === 'hline') return { ...copy, price: shift(copy.price) }
  const [first, second] = copy.points
  return {
    ...copy,
    points: [
      roundPoint({ time: first.time + later, price: shift(first.price) }),
      roundPoint({ time: second.time + later, price: shift(second.price) }),
    ],
  } as TrendLine | Rectangle
}

/** A rectangle's handles, where they are: its four corners and the middle of its four sides. */
export function rectHandles({ left, right, top, bottom }: RectPixels, extended = false): [Handle, Pixel][] {
  const middleX = (left + right) / 2
  const middleY = (top + bottom) / 2
  if (extended) {
    return [
      ['n', { x: middleX, y: top }],
      ['s', { x: middleX, y: bottom }],
    ]
  }
  return [
    ['nw', { x: left, y: top }],
    ['n', { x: middleX, y: top }],
    ['ne', { x: right, y: top }],
    ['e', { x: right, y: middleY }],
    ['se', { x: right, y: bottom }],
    ['s', { x: middleX, y: bottom }],
    ['sw', { x: left, y: bottom }],
    ['w', { x: left, y: middleY }],
  ]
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
  const left = (position.onCandle ? coords.candleX : coords.timeX)(position.start)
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
    case 'rect':
      return dragRectangle(drawing, handle, from, to, axis)
    case 'long':
    case 'short':
      return dragPosition(drawing, handle, from, to, axis)
  }
}

/**
 * A rectangle with a handle dragged: a corner moves the two edges it's on, a
 * side its one, the body all four, each as far as the pointer did (instants
 * by candles, prices by their difference). Worked out from the rectangle as
 * it was, so an edge dragged past the opposite one turns the rectangle over
 * without a jump; kept with its first corner top left, to the second and the tick.
 */
function dragRectangle(rect: Rectangle, handle: Handle, from: Anchor, to: Anchor, axis: TimeAxis): Rectangle {
  const [a, b] = rect.points
  // The sides a handle is on (n, e, s, w): a corner's two, a side's one; the body moves all
  const moves = (side: string) => handle === 'body' || handle.includes(side)
  const later = (time: number) => movePoint({ time, price: 0 }, from, to, axis).time
  const shift = (price: number) => price + to.price - from.price
  let left = Math.min(a.time, b.time)
  let right = Math.max(a.time, b.time)
  let high = Math.max(a.price, b.price)
  let low = Math.min(a.price, b.price)
  // Stretched across the pane, only its prices move
  if (!rect.extended && moves('w')) left = later(left)
  if (!rect.extended && moves('e')) right = later(right)
  if (moves('n')) high = shift(high)
  if (moves('s')) low = shift(low)
  return {
    ...rect,
    points: [
      roundPoint({ time: Math.min(left, right), price: Math.max(high, low) }),
      roundPoint({ time: Math.max(left, right), price: Math.min(high, low) }),
    ],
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
  if (!position.onCandle) return dragPlaced(position, handle, from, to, axis)
  // Dragged from where it's drawn; one moved to another time is placed by hand
  const drawn = candleStart(position.start, axis)
  const moved = dragPlaced({ ...position, start: drawn }, handle, from, to, axis)
  if (moved.start === drawn) return { ...moved, start: position.start }
  delete moved.onCandle
  return moved
}

function dragPlaced(position: Position, handle: Handle, from: Anchor, to: Anchor, axis: TimeAxis): Position {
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
