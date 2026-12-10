import type {
  IChartApi,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  ISeriesPrimitiveAxisView,
  SeriesAttachedParameter,
  SeriesType,
  Time,
} from 'lightweight-charts'
import {
  drawingAt,
  drawingTime,
  candleStart,
  drawingX,
  measureLabels,
  positionHandles,
  positionLabels,
  positionPixels,
  rectHandles,
  rectPixels,
  strokeOf,
  trendLinePixels,
  trendPixels,
  type Anchor,
  type Drawing,
  type DrawingCoords,
  type HorizontalLine,
  type Hit,
  type Measure,
  type Position,
  type Styleable,
} from '../drawings.ts'
import { fillColor, lineColor } from '../drawingPalette.ts'
import type { TimeAxis } from '../liquidity.ts'

// A box on the pane, in CSS pixels, and the pane's width
export type Box = { left: number; right: number; top: number; bottom: number; pane: number }

type Target = Parameters<IPrimitivePaneRenderer['draw']>[0]

// The colors drawings are drawn in, by what they are: lines, a rectangle's
// fill, and a position's target's box and its stop's (a measure's too, up
// and down)
export type DrawingColors = { line: string; rect: string; target: string; stop: string }

// The side, in CSS pixels, of a selected drawing's handles
const HANDLE_SIZE = 7
// A position's labels: their font, and the R:R's pill's height and the space
// either side of its text, in CSS pixels
const LABEL_FONT = "600 11px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
const PILL_HEIGHT = 18
const PILL_PADDING = 7

/**
 * The user's drawings (spec 15), over everything else on the chart but the
 * crosshair, the bars' strip too: a horizontal line at its price across the
 * pane, its price on the axis; a trend line from one point to
 * the other, each at drawingX of its instant, past the candles too; a
 * position as its target's box and its stop's, touching at its entry's line,
 * from its start to its end. The one selected is drawn last, with its
 * handles and, a position, its labels centred in the part of each box on
 * screen and its R:R on the entry. They follow the zoom and scroll,
 * and give the price scale nothing (no autoscaleInfo): a line far from the
 * price doesn't squash the candles.
 */
export class DrawingsPrimitive implements ISeriesPrimitive<Time> {
  private drawings: readonly Drawing[] = []
  private selectedId: string | null = null
  private colors: DrawingColors = { line: '', rect: '', target: '', stop: '' }
  private measure: Measure | null = null
  private boxListener: ((box: Box | null) => void) | null = null
  private lastBox: Box | null = null
  private axisViews: ISeriesPrimitiveAxisView[] = []
  private times: readonly number[] = []
  private interval = 0
  private chart: IChartApi | null = null
  private series: ISeriesApi<SeriesType, Time> | null = null
  private requestUpdate: (() => void) | null = null
  private readonly views: readonly IPrimitivePaneView[]
  // The labels' text color, over the line's
  private labelText: string

  constructor(labelText: string) {
    this.labelText = labelText
    this.views = [{ zOrder: () => 'top', renderer: () => ({ draw: (t) => this.draw(t) }) }]
  }

  /** The labels' text color, from the theme. */
  setLabelText(labelText: string) {
    this.labelText = labelText
    this.requestUpdate?.()
  }

  /** The drawings, in the order they were made, the one selected (if any), and their colors. */
  setDrawings(drawings: readonly Drawing[], selectedId: string | null, colors: DrawingColors) {
    this.drawings = drawings
    this.selectedId = selectedId
    this.colors = colors
    this.axisViews = drawings
      .filter((drawing): drawing is HorizontalLine => drawing.kind === 'hline')
      .map((line) => this.axisView(line))
    this.requestUpdate?.()
  }

  /** The measure on the chart, if any: never one of the drawings, so never selected nor kept. */
  setMeasure(measure: Measure | null) {
    this.measure = measure
    this.requestUpdate?.()
  }

  /** The candles' start times, in order, and their length in seconds, which place each instant. */
  setCandles(times: readonly number[], interval: number) {
    this.times = times
    this.interval = interval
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

  priceAxisViews() {
    return this.axisViews
  }

  /** The candles on the chart now, as drawingX and drawingTime place instants; null before it's attached. */
  axis(): TimeAxis | null {
    const { chart } = this
    if (!chart) return null
    const timeScale = chart.timeScale()
    return {
      times: this.times,
      interval: this.interval,
      barSpacing: timeScale.options().barSpacing,
      xOf: (time: number) => timeScale.timeToCoordinate(time as Time),
    }
  }

  /** Where drawings are on the pane now, in CSS pixels; null before it's attached. */
  coords(): DrawingCoords | null {
    const { chart, series } = this
    const axis = this.axis()
    if (!chart || !series || !axis) return null
    return {
      priceY: (price) => series.priceToCoordinate(price),
      timeX: (time) => drawingX(time, axis),
      candleX: (time) => drawingX(candleStart(time, axis), axis),
      width: chart.paneSize().width,
    }
  }

  /** The instant and price at a point of the pane, in CSS pixels; null off the price scale. */
  anchorAt(x: number, y: number): Anchor | null {
    const price = this.series?.coordinateToPrice(y) ?? null
    if (price === null) return null
    const axis = this.axis()
    return { time: axis && drawingTime(x, axis), price }
  }

  // The context's stroke set for a drawing's width and dash, in device pixels
  private stroke(
    context: CanvasRenderingContext2D,
    drawing: Styleable,
    color: string,
    ratio: number,
    thickness: number,
  ) {
    const { width, dash } = strokeOf(drawing)
    context.lineWidth = thickness * width
    context.strokeStyle = color
    context.setLineDash(dash.map((length) => length * ratio))
  }

  /** The selected drawing's box on the pane, in CSS pixels; null if none, a position, or off the scale. */
  selectedBox(): Box | null {
    const coords = this.coords()
    const drawing = this.drawings.find((candidate) => candidate.id === this.selectedId)
    if (!coords || !drawing) return null
    if (drawing.kind === 'hline') {
      const y = coords.priceY(drawing.price)
      return y === null ? null : { left: 0, right: coords.width, top: y, bottom: y, pane: coords.width }
    }
    if (drawing.kind === 'rect') {
      const pixels = rectPixels(drawing, coords)
      return pixels && { ...pixels, pane: coords.width }
    }
    if (drawing.kind === 'trend') {
      const ends = trendPixels(drawing, coords)
      if (!ends) return null
      const [a, b] = trendLinePixels(drawing, coords) ?? ends
      return { left: Math.min(a.x, b.x), right: Math.max(a.x, b.x), top: Math.min(a.y, b.y), bottom: Math.max(a.y, b.y), pane: coords.width }
    }
    return null
  }

  /** The drawing at a point of the pane, in CSS pixels, and the part of it there. */
  drawingAt(x: number, y: number): Hit | null {
    const coords = this.coords()
    return coords ? drawingAt(this.drawings, x, y, coords, this.selectedId) : null
  }

  // Its price, as the indicators' labels are: `763.53`
  private axisView({ price, color }: HorizontalLine): ISeriesPrimitiveAxisView {
    return {
      coordinate: () => this.series?.priceToCoordinate(price) ?? -1,
      text: () => this.series?.priceFormatter().format(price) ?? String(price),
      textColor: () => this.labelText,
      backColor: () => lineColor(color, this.colors.line),
      visible: () => this.series?.priceToCoordinate(price) != null,
    }
  }

  /** Hears the selected drawing's box whenever it changes on screen (null: none). */
  setBoxListener(listener: ((box: Box | null) => void) | null) {
    this.boxListener = listener
  }

  // Told to the listener only when it moved, so the page can follow pans and zooms
  private reportBox() {
    if (!this.boxListener) return
    const box = this.selectedBox()
    const last = this.lastBox
    const same =
      box === last ||
      (box !== null && last !== null && box.left === last.left && box.right === last.right && box.pane === last.pane && box.top === last.top && box.bottom === last.bottom)
    if (same) return
    this.lastBox = box
    this.boxListener(box)
  }

  private draw(target: Target) {
    this.reportBox()
    const coords = this.coords()
    if (!coords || (this.drawings.length === 0 && !this.measure)) return
    // The one selected over the others
    const selected = this.drawings.find((drawing) => drawing.id === this.selectedId)
    const order = [...this.drawings.filter((drawing) => drawing !== selected), ...(selected ? [selected] : [])]
    target.useBitmapCoordinateSpace(({ context, bitmapSize, horizontalPixelRatio, verticalPixelRatio }) => {
      // The pane's width, in CSS pixels
      const width = bitmapSize.width / horizontalPixelRatio
      const thickness = Math.max(1, Math.floor(verticalPixelRatio))
      // A selected drawing's handle, centred on a point in CSS pixels
      const handle = (x: number, y: number, color: string) => {
        const side = Math.round(HANDLE_SIZE * horizontalPixelRatio)
        const left = Math.round(x * horizontalPixelRatio - side / 2)
        const top = Math.round(y * verticalPixelRatio - side / 2)
        context.fillStyle = this.labelText
        context.fillRect(left, top, side, side)
        context.lineWidth = thickness
        context.strokeStyle = color
        context.strokeRect(left + thickness / 2, top + thickness / 2, side - thickness, side - thickness)
      }
      for (const drawing of order) {
        switch (drawing.kind) {
          case 'hline': {
            const y = coords.priceY(drawing.price)
            if (y === null) continue
            const color = lineColor(drawing.color, this.colors.line)
            const stroke = strokeOf(drawing)
            if (stroke.dash.length === 0) {
              // A solid line on whole device pixels, so it stays sharp
              const size = thickness * stroke.width
              const top = Math.round(y * verticalPixelRatio - size / 2)
              context.fillStyle = color
              context.fillRect(0, top, bitmapSize.width, size)
            } else {
              this.stroke(context, drawing, color, horizontalPixelRatio, thickness)
              context.beginPath()
              const lineY = Math.round(y * verticalPixelRatio) + 0.5
              context.moveTo(0, lineY)
              context.lineTo(bitmapSize.width, lineY)
              context.stroke()
              context.setLineDash([])
            }
            // Its handle, in the middle of the pane
            if (drawing === selected && !drawing.locked) handle(width / 2, y, color)
            break
          }
          case 'trend': {
            const ends = trendPixels(drawing, coords)
            if (!ends) continue
            const [first, second] = ends
            const [from, to] = trendLinePixels(drawing, coords) ?? ends
            const color = lineColor(drawing.color, this.colors.line)
            this.stroke(context, drawing, color, horizontalPixelRatio, thickness)
            context.beginPath()
            context.moveTo(from.x * horizontalPixelRatio, from.y * verticalPixelRatio)
            context.lineTo(to.x * horizontalPixelRatio, to.y * verticalPixelRatio)
            context.stroke()
            context.setLineDash([])
            if (drawing === selected && !drawing.locked) {
              handle(first.x, first.y, color)
              handle(second.x, second.y, color)
            }
            break
          }
          case 'rect': {
            const pixels = rectPixels(drawing, coords)
            if (!pixels) continue
            const left = Math.round(pixels.left * horizontalPixelRatio)
            const right = Math.round(pixels.right * horizontalPixelRatio)
            const top = Math.round(pixels.top * verticalPixelRatio)
            const bottom = Math.round(pixels.bottom * verticalPixelRatio)
            const color = lineColor(drawing.color, this.colors.line)
            context.fillStyle = fillColor(drawing.color, this.colors.rect)
            context.fillRect(left, top, right - left, bottom - top)
            // A 1 px border on whole device pixels, inside the fill's edge
            this.stroke(context, drawing, color, horizontalPixelRatio, thickness)
            const border = context.lineWidth
            context.strokeRect(left + border / 2, top + border / 2, right - left - border, bottom - top - border)
            context.setLineDash([])
            if (drawing === selected && !drawing.locked) for (const [, at] of rectHandles(pixels, drawing.extended)) handle(at.x, at.y, color)
            break
          }
          case 'long':
          case 'short': {
            const pixels = positionPixels(drawing, coords)
            if (!pixels) continue
            const { left, right, entryY } = pixels
            const box = (y: number, color: string) => {
              const x = Math.round(left * horizontalPixelRatio)
              const top = Math.round(Math.min(y, entryY) * verticalPixelRatio)
              const bottom = Math.round(Math.max(y, entryY) * verticalPixelRatio)
              context.fillStyle = color
              context.fillRect(x, top, Math.round(right * horizontalPixelRatio) - x, bottom - top)
            }
            box(pixels.targetY, this.colors.target)
            box(pixels.stopY, this.colors.stop)
            // The entry's line across both
            const lineTop = Math.round(entryY * verticalPixelRatio - thickness / 2)
            const lineLeft = Math.round(left * horizontalPixelRatio)
            context.fillStyle = this.colors.line
            context.fillRect(lineLeft, lineTop, Math.round(right * horizontalPixelRatio) - lineLeft, thickness)
            if (drawing === selected) {
              // Its labels, in CSS pixels
              context.save()
              context.scale(horizontalPixelRatio, verticalPixelRatio)
              this.drawLabels(context, drawing, pixels.targetY, pixels.stopY, entryY, {
                left: Math.max(left, 0),
                right: Math.min(right, width),
                width,
              })
              context.restore()
              for (const [, at] of positionHandles(pixels)) handle(at.x, at.y, this.colors.line)
            }
            break
          }
        }
      }
      if (this.measure) {
        context.save()
        context.scale(horizontalPixelRatio, verticalPixelRatio)
        this.drawMeasure(context, this.measure, coords, width, bitmapSize.height / verticalPixelRatio)
        context.restore()
      }
    })
  }

  // The measure: a box between its two points, up (the target's color) or
  // down (the stop's), a cross of arrows through its middle and its labels
  // in a pill under it (over it if it won't fit), kept whole on the pane
  private drawMeasure(
    context: CanvasRenderingContext2D,
    measure: Measure,
    coords: DrawingCoords,
    width: number,
    height: number,
  ) {
    const axis = this.axis()
    const x1 = coords.timeX(measure.first.time)
    const x2 = coords.timeX(measure.second.time)
    const y1 = coords.priceY(measure.first.price)
    const y2 = coords.priceY(measure.second.price)
    if (!axis || x1 === null || x2 === null || y1 === null || y2 === null) return
    const left = Math.min(x1, x2)
    const right = Math.max(x1, x2)
    const top = Math.min(y1, y2)
    const bottom = Math.max(y1, y2)
    context.fillStyle = measure.second.price >= measure.first.price ? this.colors.target : this.colors.stop
    context.fillRect(left, top, right - left, bottom - top)
    // The arrows, from the first point's side to the second's
    const middleX = (left + right) / 2
    const middleY = (top + bottom) / 2
    context.strokeStyle = this.colors.line
    context.fillStyle = this.colors.line
    context.lineWidth = 1
    const arrow = (fromX: number, fromY: number, toX: number, toY: number) => {
      const length = Math.hypot(toX - fromX, toY - fromY)
      if (length < 1) return
      const angle = Math.atan2(toY - fromY, toX - fromX)
      context.beginPath()
      context.moveTo(fromX, fromY)
      context.lineTo(toX, toY)
      context.stroke()
      const head = Math.min(6, length)
      context.beginPath()
      context.moveTo(toX, toY)
      context.lineTo(toX - head * Math.cos(angle - Math.PI / 6), toY - head * Math.sin(angle - Math.PI / 6))
      context.lineTo(toX - head * Math.cos(angle + Math.PI / 6), toY - head * Math.sin(angle + Math.PI / 6))
      context.closePath()
      context.fill()
    }
    arrow(middleX, y1, middleX, y2)
    arrow(x1, middleY, x2, middleY)
    // The labels
    const labels = measureLabels(measure, axis)
    context.font = LABEL_FONT
    context.textBaseline = 'middle'
    context.textAlign = 'center'
    const lines = [labels.change, labels.span]
    const pillWidth = Math.ceil(Math.max(...lines.map((line) => context.measureText(line).width))) + 2 * PILL_PADDING
    const pillHeight = lines.length * PILL_HEIGHT - 4
    const x = Math.max(Math.min(middleX, width - pillWidth / 2), pillWidth / 2)
    // Under the box, or over it if that's off the pane
    const below = bottom + 6 + pillHeight <= height
    const pillTop = below ? bottom + 6 : Math.max(top - 6 - pillHeight, 0)
    context.beginPath()
    context.roundRect(Math.round(x - pillWidth / 2) + 0.5, Math.round(pillTop) + 0.5, pillWidth, pillHeight, 6)
    context.fillStyle = this.labelText
    context.fill()
    context.strokeStyle = this.colors.line
    context.stroke()
    context.fillStyle = this.colors.line
    lines.forEach((line, index) => context.fillText(line, x, pillTop + 2 + PILL_HEIGHT * (index + 0.5) - 2))
  }

  // A position's labels, centred across the part of it on screen: its
  // target's and its stop's in the middle of their boxes (past a box too
  // short for it), its R:R in a pill on its entry
  private drawLabels(
    context: CanvasRenderingContext2D,
    position: Position,
    targetY: number,
    stopY: number,
    entryY: number,
    shown: { left: number; right: number; width: number },
  ) {
    if (shown.right <= shown.left) return
    const labels = positionLabels(position)
    context.font = LABEL_FONT
    context.textBaseline = 'middle'
    context.textAlign = 'center'
    context.fillStyle = this.colors.line
    // Centred across the part on screen, but kept whole on the pane: a
    // position cut by its edge doesn't cut its labels
    const centre = (width: number) => {
      const middle = (shown.left + shown.right) / 2
      return Math.max(Math.min(middle, shown.width - width / 2), width / 2)
    }
    // In the middle of its box, or past its far edge if the box is too short
    // to hold it clear of the R:R's pill
    const boxLabel = (text: string, y: number) => {
      const height = Math.abs(y - entryY)
      const away = Math.sign(y - entryY) || 1
      const labelY = height >= 2 * PILL_HEIGHT ? (y + entryY) / 2 : y + away * PILL_HEIGHT
      context.fillText(text, centre(context.measureText(text).width), labelY)
    }
    boxLabel(labels.target, targetY)
    boxLabel(labels.stop, stopY)
    const width = Math.ceil(context.measureText(labels.rr).width) + 2 * PILL_PADDING
    const x = centre(width)
    // Half-pixel offsets keep the 1 px border sharp
    context.beginPath()
    context.roundRect(Math.round(x - width / 2) + 0.5, Math.round(entryY - PILL_HEIGHT / 2) + 0.5, width, PILL_HEIGHT, PILL_HEIGHT / 2)
    context.fillStyle = this.labelText
    context.fill()
    context.lineWidth = 1
    context.strokeStyle = this.colors.line
    context.stroke()
    context.fillStyle = this.colors.line
    context.fillText(labels.rr, x, entryY)
  }
}
