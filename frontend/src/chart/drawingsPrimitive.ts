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
import { drawingAt, type Drawing, type DrawingCoords, type Hit } from '../drawings.ts'

type Target = Parameters<IPrimitivePaneRenderer['draw']>[0]

// The colors drawings are drawn in, by what they are
export type DrawingColors = { line: string }

// The side, in CSS pixels, of a selected drawing's handles
const HANDLE_SIZE = 7

/**
 * The user's drawings (spec 15), over everything else on the chart but the
 * crosshair, cut off at the bars' strip: a horizontal line at its price
 * across the candles, its price on the axis. The one selected is drawn last,
 * with its handle. They follow the zoom and scroll, and give the price scale
 * nothing (no autoscaleInfo): a line far from the price doesn't squash the
 * candles.
 */
export class DrawingsPrimitive implements ISeriesPrimitive<Time> {
  private drawings: readonly Drawing[] = []
  private selectedId: string | null = null
  private colors: DrawingColors = { line: '' }
  private axisViews: ISeriesPrimitiveAxisView[] = []
  private chart: IChartApi | null = null
  private series: ISeriesApi<SeriesType, Time> | null = null
  private requestUpdate: (() => void) | null = null
  private readonly views: readonly IPrimitivePaneView[]
  // The width, in CSS pixels, of the bars' strip at the right of a pane this wide
  private readonly stripWidth: (paneWidth: number) => number
  // The labels' text color, over the line's
  private readonly labelText: string

  constructor(stripWidth: (paneWidth: number) => number, labelText: string) {
    this.stripWidth = stripWidth
    this.labelText = labelText
    this.views = [{ zOrder: () => 'top', renderer: () => ({ draw: (t) => this.draw(t) }) }]
  }

  /** The drawings, in the order they were made, the one selected (if any), and their colors. */
  setDrawings(drawings: readonly Drawing[], selectedId: string | null, colors: DrawingColors) {
    this.drawings = drawings
    this.selectedId = selectedId
    this.colors = colors
    this.axisViews = drawings.map((drawing) => this.axisView(drawing))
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

  /** Where drawings are on the pane now, in CSS pixels; null before it's attached. */
  coords(): DrawingCoords | null {
    const { chart, series } = this
    if (!chart || !series) return null
    const width = chart.timeScale().width()
    return {
      priceY: (price) => series.priceToCoordinate(price),
      reach: width - this.stripWidth(width),
    }
  }

  /** The drawing at a point of the pane, in CSS pixels, and the part of it there. */
  drawingAt(x: number, y: number): Hit | null {
    const coords = this.coords()
    return coords ? drawingAt(this.drawings, x, y, coords, this.selectedId) : null
  }

  // Its price, as the indicators' labels are: `763.53`
  private axisView(drawing: Drawing): ISeriesPrimitiveAxisView {
    const { price } = drawing
    return {
      coordinate: () => this.series?.priceToCoordinate(price) ?? -1,
      text: () => this.series?.priceFormatter().format(price) ?? String(price),
      textColor: () => this.labelText,
      backColor: () => this.colors.line,
      visible: () => this.series?.priceToCoordinate(price) != null,
    }
  }

  private draw(target: Target) {
    const coords = this.coords()
    if (!coords || this.drawings.length === 0) return
    // The one selected over the others
    const selected = this.drawings.find((drawing) => drawing.id === this.selectedId)
    const order = [...this.drawings.filter((drawing) => drawing !== selected), ...(selected ? [selected] : [])]
    target.useBitmapCoordinateSpace(({ context, horizontalPixelRatio, verticalPixelRatio }) => {
      const reach = Math.round(coords.reach * horizontalPixelRatio)
      const thickness = Math.max(1, Math.floor(verticalPixelRatio))
      context.save()
      context.beginPath()
      context.rect(0, 0, reach, context.canvas.height)
      context.clip()
      for (const drawing of order) {
        const y = coords.priceY(drawing.price)
        if (y === null) continue
        // A 1 px line on whole device pixels, so it stays sharp
        const top = Math.round(y * verticalPixelRatio - thickness / 2)
        context.fillStyle = this.colors.line
        context.fillRect(0, top, reach, thickness)
        if (drawing === selected) {
          // Its handle, in the middle of the candles
          const side = Math.round(HANDLE_SIZE * horizontalPixelRatio)
          const left = Math.round(reach / 2 - side / 2)
          const handleTop = Math.round(y * verticalPixelRatio - side / 2)
          context.fillStyle = this.labelText
          context.fillRect(left, handleTop, side, side)
          context.lineWidth = thickness
          context.strokeStyle = this.colors.line
          context.strokeRect(left + thickness / 2, handleTop + thickness / 2, side - thickness, side - thickness)
        }
      }
      context.restore()
    })
  }
}
