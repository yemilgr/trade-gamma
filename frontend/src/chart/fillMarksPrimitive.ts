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
import type { PlacedMark } from '../fillMarks.ts'

type Target = Parameters<IPrimitivePaneRenderer['draw']>[0]

// The colors, read from the theme: a purchase's and a sale's, and the outline that sets them off the candles
export type FillMarkColors = { buy: string; sell: string; outline: string }

// A triangle's size, the gap between stacked ones, and its label's
const SIZE = 20
const GAP = 4
const FONT = "600 14px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"

/**
 * The corners of a mark's triangle with its apex at (x, y), the price: a
 * purchase points up from below it, a sale points down from above it. A
 * stacked one (depth) sits farther from the price, a triangle and a gap
 * each.
 */
export function triangle(x: number, y: number, action: 'BUY' | 'SELL', depth: number): [number, number][] {
  const sign = action === 'BUY' ? 1 : -1
  const apex = y + sign * depth * (SIZE + GAP)
  const base = apex + sign * SIZE
  return [
    [x, apex],
    [x - SIZE / 2, base],
    [x + SIZE / 2, base],
  ]
}

/**
 * Fill marks (spec 33): a triangle for each order executed, on its candle at
 * the price, green pointing up for a purchase and red pointing down for a
 * sale, with the shares beside it (`+100`).
 */
export class FillMarksPrimitive implements ISeriesPrimitive<Time> {
  private marks: readonly PlacedMark[] = []
  private series: ISeriesApi<SeriesType, Time> | null = null
  private chart: IChartApi | null = null
  private requestUpdate: (() => void) | null = null
  private colors: FillMarkColors
  private readonly views: readonly IPrimitivePaneView[]

  constructor(colors: FillMarkColors) {
    this.colors = colors
    this.views = [{ zOrder: () => 'top', renderer: () => ({ draw: (target) => this.draw(target) }) }]
  }

  setColors(colors: FillMarkColors) {
    this.colors = colors
    this.requestUpdate?.()
  }

  /** Draw these marks instead of the last ones. */
  setMarks(marks: readonly PlacedMark[]) {
    this.marks = marks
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

  private draw(target: Target) {
    const { series, chart } = this
    if (!series || !chart || this.marks.length === 0) return
    target.useMediaCoordinateSpace(({ context, mediaSize }) => {
      context.font = FONT
      context.textBaseline = 'middle'
      for (const mark of this.marks) {
        const x = chart.timeScale().timeToCoordinate(mark.time as Time)
        const y = series.priceToCoordinate(mark.price)
        if (x === null || y === null || x < -SIZE || x > mediaSize.width + SIZE) continue
        const color = mark.action === 'BUY' ? this.colors.buy : this.colors.sell
        const corners = triangle(x, y, mark.action, mark.depth)
        context.beginPath()
        corners.forEach(([cx, cy], i) => (i === 0 ? context.moveTo(cx, cy) : context.lineTo(cx, cy)))
        context.closePath()
        context.fillStyle = color
        context.fill()
        context.strokeStyle = this.colors.outline
        context.lineWidth = 1.5
        context.stroke()
        context.fillStyle = color
        context.fillText(mark.text, x + SIZE / 2 + 3, (corners[0][1] + corners[1][1]) / 2)
      }
    })
  }
}
