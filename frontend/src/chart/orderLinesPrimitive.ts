import type {
  IChartApi,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  SeriesAttachedParameter,
  SeriesType,
  Time,
} from 'lightweight-charts'
import { lineLabel, linkedLines, quantityLabel, stacked, type OrderLine, type OrderRole } from '../orderLines.ts'
import { canvasFont } from '../font.ts'

type Target = Parameters<IPrimitivePaneRenderer['draw']>[0]

// The colors, read from the theme: a take profit's and a stop loss's, the
// other orders', and the text over a filled pill
export type OrderLineColors = { profit: string; loss: string; plain: string; text: string; background: string }

// Where a line is held by the pointer, and the price it shows
export type OrderDrag = { id: number; price: number; outside: boolean }

// A pill's height, the space either side of its text, the gap to the pane's
// right edge and between stacked pills, and how near a line the pointer is on it
export const HEIGHT = 18
export const PADDING = 7
export const MARGIN = 8
const GAP = 2
const NEAR = 4
const LOCK = 10
// The cancel cross at a pill's right end: its glyph size and the space before it
export const CROSS = 7
const CROSS_GAP = 6
// How far left each further link sits, so two don't run over each other
const LINK_STEP = 10

type Box = { left: number; top: number; width: number }

/** The pills' font, the order bar's and the pending Bracket's too. */
export function font(): string {
  return canvasFont(600, 11)
}

let measuring: CanvasRenderingContext2D | null = null
export function textWidth(text: string): number {
  measuring ??= document.createElement('canvas').getContext('2d')
  if (!measuring) return text.length * 7
  measuring.font = font()
  return Math.ceil(measuring.measureText(text).width)
}

/**
 * Order lines (spec 32): each live order with a price on the contract as a
 * horizontal line across the pane with a pill at its right end, `TP 4.20 · 2`;
 * an option's Underlying stop on its underlying's chart, `SL 396.00 · 5 × 400 C`.
 * A movable one is a solid line in its role's color (take profit, stop loss,
 * other); a locked one is dashed and outlined, with a padlock. Lines at the
 * same price stack their pills upwards, the first on top. `lineAt` finds what
 * the pointer is on, for the chart to drag.
 */
export class OrderLinesPrimitive implements ISeriesPrimitive<Time> {
  private lines: OrderLine[] = []
  private drag: OrderDrag | null = null
  private pending: readonly OrderDrag[] = []
  private cancellable = false
  private series: ISeriesApi<SeriesType, Time> | null = null
  private requestUpdate: (() => void) | null = null
  private chart: IChartApi | null = null
  private readonly views: readonly IPrimitivePaneView[]

  private colors: OrderLineColors

  constructor(colors: OrderLineColors) {
    this.colors = colors
    this.views = [{ zOrder: () => 'top', renderer: () => ({ draw: (target) => this.draw(target) }) }]
  }

  setColors(colors: OrderLineColors) {
    this.colors = colors
    this.requestUpdate?.()
  }

  /** Draw these lines instead of the last ones. */
  setLines(lines: OrderLine[]) {
    this.lines = lines
    this.requestUpdate?.()
  }

  /** Show the cancel cross on each pill (not while IB is out), or none. */
  setCancellable(cancellable: boolean) {
    this.cancellable = cancellable
    this.requestUpdate?.()
  }

  /** Show a line at the price the pointer holds it at, or none. */
  setDrag(drag: OrderDrag | null) {
    this.drag = drag
    this.requestUpdate?.()
  }

  /** Show a line at the price it was dropped on, while the account hasn't yet, or none. */
  setPending(pending: readonly OrderDrag[]) {
    this.pending = pending
    this.requestUpdate?.()
  }

  attached({ chart, series, requestUpdate }: SeriesAttachedParameter<Time>) {
    this.chart = chart
    this.series = series
    this.requestUpdate = requestUpdate
  }

  detached() {
    this.chart = null
    this.series = null
    this.requestUpdate = null
  }

  paneViews() {
    return this.views
  }

  // The price a line is shown at: where it is held, else its own
  private priceOf(line: OrderLine): number {
    if (this.drag?.id === line.id) return this.drag.price
    return this.pending.find((move) => move.id === line.id)?.price ?? line.price
  }

  // Each line with its y, and the pill's box for its stack position
  private place(): { line: OrderLine; y: number; box: Box }[] {
    const series = this.series
    if (!series || !this.chart) return []
    // Read from the chart, so a hit-test before the first draw has it too
    const paneWidth = this.chart.timeScale().width()
    const placed: { line: OrderLine; y: number; box: Box }[] = []
    for (const { line, depth } of stacked(this.lines)) {
      const price = this.priceOf(line)
      const y = series.priceToCoordinate(price)
      if (y === null) continue
      const width =
        textWidth(lineLabel(line, price)) + 2 * PADDING + (line.modifiable ? 0 : LOCK + 4) + this.crossWidth(line)
      // A line held elsewhere leaves the stack it was in
      const above = this.drag?.id === line.id ? 0 : depth
      const top = Math.round(y - HEIGHT / 2) - above * (HEIGHT + GAP)
      placed.push({ line, y, box: { left: paneWidth - MARGIN - width, top, width } })
    }
    return placed
  }

  /**
   * The line the pointer is on, at a point of the pane in CSS pixels: on a
   * pill (any of a stack's), else on the line itself, where the top of those
   * at that price is the one.
   */
  lineAt(x: number, y: number): OrderLine | null {
    const placed = this.place()
    const onPill = placed.find(({ box }) => x >= box.left && x <= box.left + box.width && y >= box.top && y <= box.top + HEIGHT)
    if (onPill) return onPill.line
    // Stacked at one price, the first listed is on top
    return placed.find((p) => Math.abs(p.y - y) <= NEAR)?.line ?? null
  }

  // A trail's start line is no order: nothing to cancel
  private crossWidth(line: OrderLine): number {
    return this.cancellable && !line.start ? CROSS + CROSS_GAP : 0
  }

  /** The line whose pill the pointer is on, at a point of the pane in CSS pixels. */
  pillAt(x: number, y: number): OrderLine | null {
    return (
      this.place().find(({ box }) => x >= box.left && x <= box.left + box.width && y >= box.top && y <= box.top + HEIGHT)
        ?.line ?? null
    )
  }

  /** The line whose cancel cross the pointer is on, at a point of the pane in CSS pixels. */
  crossAt(x: number, y: number): OrderLine | null {
    if (!this.cancellable) return null
    const zone = CROSS + CROSS_GAP + PADDING / 2
    return (
      this.place().find(
        ({ line, box }) =>
          !line.start && x >= box.left + box.width - zone && x <= box.left + box.width && y >= box.top && y <= box.top + HEIGHT,
      )?.line ?? null
    )
  }

  /** The line whose quantity, at the end of its pill's text, the pointer is on. */
  quantityAt(x: number, y: number): OrderLine | null {
    const hit = this.place().find(
      ({ box }) => x >= box.left && x <= box.left + box.width && y >= box.top && y <= box.top + HEIGHT,
    )
    if (!hit?.line.resizable) return null
    const { line, box } = hit
    const right = box.left + PADDING + (line.modifiable ? 0 : LOCK + 4) + textWidth(lineLabel(line, this.priceOf(line)))
    const left = right - textWidth(`· ${quantityLabel(line)}`)
    return x >= left - 3 && x <= right + 3 ? line : null
  }

  private colorOf(role: OrderRole): string {
    if (role === 'tp') return this.colors.profit
    if (role === 'sl') return this.colors.loss
    return this.colors.plain
  }

  // A dashed upright between the lines that cancel each other, under the pills,
  // through the middle of the narrowest one
  private drawLinks(context: CanvasRenderingContext2D) {
    const placed = this.place()
    linkedLines(this.lines).forEach((group, index) => {
      const ends = placed.filter((p) => group.includes(p.line))
      if (ends.length < 2) return
      const narrowest = ends.reduce((a, b) => (b.box.width < a.box.width ? b : a)).box
      const x = narrowest.left + narrowest.width / 2 - index * LINK_STEP
      drawLink(context, x, ends.map((end) => end.y), this.colors.plain)
    })
  }

  private draw(target: Target) {
    if (!this.series || this.lines.length === 0) return
    target.useMediaCoordinateSpace(({ context, mediaSize }) => {
      context.font = font()
      context.textBaseline = 'middle'
      context.lineWidth = 1
      this.drawLinks(context)
      // The held line last, over the rest
      const placed = this.place().sort((a, b) => Number(this.drag?.id === a.line.id) - Number(this.drag?.id === b.line.id))
      for (const { line, y, box } of placed) {
        const held = this.drag?.id === line.id
        const color = held && this.drag?.outside ? this.colors.plain : this.colorOf(line.role)
        const row = Math.round(y) + 0.5
        context.strokeStyle = color
        context.setLineDash(line.modifiable && !line.paused && !line.start ? [] : [3, 3])
        context.globalAlpha = line.modifiable ? 1 : 0.6
        context.beginPath()
        context.moveTo(0, row)
        context.lineTo(mediaSize.width, row)
        context.stroke()
        context.setLineDash([])
        context.globalAlpha = 1
        context.beginPath()
        context.roundRect(box.left + 0.5, box.top + 0.5, box.width, HEIGHT, HEIGHT / 2)
        if (line.modifiable) {
          context.fillStyle = color
          context.fill()
          context.fillStyle = this.colors.text
        } else {
          context.fillStyle = this.colors.background
          context.fill()
          context.strokeStyle = color
          context.stroke()
          context.fillStyle = color
        }
        const textLeft = box.left + PADDING + (line.modifiable ? 0 : LOCK + 4)
        context.fillText(lineLabel(line, this.priceOf(line)), textLeft, box.top + HEIGHT / 2 + 1)
        if (this.cancellable && !line.start) drawCross(context, box.left + box.width - PADDING - CROSS + 1, box.top + HEIGHT / 2, line.modifiable ? this.colors.text : color)
        if (!line.modifiable) drawLock(context, box.left + PADDING, box.top + HEIGHT / 2, color)
      }
    })
  }
}

// A small padlock: a body and a shackle, centred vertically on y
function drawLock(context: CanvasRenderingContext2D, x: number, y: number, color: string) {
  context.strokeStyle = color
  context.fillStyle = color
  context.beginPath()
  context.arc(x + LOCK / 2, y - 1, 2.5, Math.PI, 0)
  context.stroke()
  context.fillRect(x + 1, y - 1, LOCK - 2, 6)
}

/** The dashed upright joining the lines at these heights: one cancels the other. */
export function drawLink(context: CanvasRenderingContext2D, x: number, ys: readonly number[], color: string) {
  const column = Math.round(x) + 0.5
  context.strokeStyle = color
  context.lineWidth = 1
  context.setLineDash([4, 4])
  context.beginPath()
  context.moveTo(column, Math.min(...ys))
  context.lineTo(column, Math.max(...ys))
  context.stroke()
  context.setLineDash([])
}

// A small cross centred vertically on y, its left edge at x
export function drawCross(context: CanvasRenderingContext2D, x: number, y: number, color: string) {
  context.strokeStyle = color
  context.lineWidth = 1.5
  context.beginPath()
  context.moveTo(x, y - CROSS / 2 + 0.5)
  context.lineTo(x + CROSS - 1, y + CROSS / 2 - 0.5)
  context.moveTo(x + CROSS - 1, y - CROSS / 2 + 0.5)
  context.lineTo(x, y + CROSS / 2 - 0.5)
  context.stroke()
  context.lineWidth = 1
}
