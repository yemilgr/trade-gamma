// The drawings' model (spec 15), pure: what the user draws over a ticker's
// chart, anchored to prices (and, for the kinds to come, instants), so it
// follows the zoom and scroll and is the same at every interval

// The smallest price step: prices are kept to it
export const TICK = 0.01
// Ticks to the dollar: dividing by it leaves no float residue (0.35, not
// 0.35000000000000003 as 35 × 0.01 is)
const TICKS_PER_UNIT = Math.round(1 / TICK)

// A line at one price, across the whole chart
export type HorizontalLine = { id: string; kind: 'hline'; price: number }

// Every kind of drawing; each is told apart by its kind
export type Drawing = HorizontalLine

// The drawing tool on: the cursor, which draws nothing, or a kind to draw
export type Tool = 'cursor' | Drawing['kind']

// The part of a drawing grabbed: its body moves all of it; the kinds to
// come add their own handles (a trend line's ends, a position's prices)
export type Handle = 'body'

// A point of the chart: an instant (Unix seconds; null where no candle
// places one) and a price
export type Anchor = { time: number | null; price: number }

/** A price to the tick. */
export function roundPrice(price: number): number {
  return Math.round(price * TICKS_PER_UNIT) / TICKS_PER_UNIT
}

/** A horizontal line at the price clicked, to the tick, with the id given. */
export function newHorizontalLine(id: string, price: number): HorizontalLine {
  return { id, kind: 'hline', price: roundPrice(price) }
}

// How far, in pixels, from a line or a handle the pointer grabs it
export const GRAB_PIXELS = 5

// Where drawings are on screen, in CSS pixels from the pane's top left: a
// price's y (null off the scale), and the right edge of the candles, the
// bars' strip beyond it
export type DrawingCoords = { priceY: (price: number) => number | null; reach: number }

// A drawing under the pointer, and the part of it there
export type Hit = { drawing: Drawing; handle: Handle }

/** The part of a drawing at a point, if the point is on it. */
function hitOf(drawing: Drawing, x: number, y: number, coords: DrawingCoords): Hit | null {
  if (x > coords.reach) return null
  const lineY = coords.priceY(drawing.price)
  if (lineY === null || Math.abs(y - lineY) > GRAB_PIXELS) return null
  return { drawing, handle: 'body' }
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
 * The drawing as it is with the handle grabbed at from dragged to: the body
 * moves as far as the pointer did, so it doesn't jump to it. A new drawing,
 * to the tick; the one given is left as it was.
 */
export function drag(drawing: Drawing, handle: Handle, from: Anchor, to: Anchor): Drawing {
  switch (handle) {
    case 'body':
      return { ...drawing, price: roundPrice(drawing.price + to.price - from.price) }
  }
}
