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
import type { Bar } from '../protectiveOrders.ts'
import { font, HEIGHT, MARGIN, PADDING, textWidth, type OrderLineColors } from './orderLinesPrimitive.ts'

type Target = Parameters<IPrimitivePaneRenderer['draw']>[0]

/**
 * The order bar (spec 37): the horizontal line with a pill at its right end
 * that follows the pointer while a protective order's shortcut is armed. A
 * stop and a trail are in the stop loss color, a take profit in the take
 * profit color; where the order would be refused it is dashed, in the loss
 * color, with a cross after its text.
 */
export class OrderBarPrimitive implements ISeriesPrimitive<Time> {
  private bar: Bar | null = null
  private series: ISeriesApi<SeriesType, Time> | null = null
  private chart: IChartApi | null = null
  private requestUpdate: (() => void) | null = null
  private colors: OrderLineColors
  private readonly views: readonly IPrimitivePaneView[]

  constructor(colors: OrderLineColors) {
    this.colors = colors
    this.views = [{ zOrder: () => 'top', renderer: () => ({ draw: (target) => this.draw(target) }) }]
  }

  setColors(colors: OrderLineColors) {
    this.colors = colors
    this.requestUpdate?.()
  }

  /** Show the bar at this price, or none. */
  setBar(bar: Bar | null) {
    this.bar = bar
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
    const bar = this.bar
    if (!bar || !this.series || !this.chart) return
    const y = this.series.priceToCoordinate(bar.price)
    if (y === null) return
    const profit = bar.kind === 'take_profit' || bar.kind === 'underlying_target'
    const color = bar.valid && profit ? this.colors.profit : this.colors.loss
    const text = bar.valid ? bar.label : `${bar.label} ✕`
    target.useMediaCoordinateSpace(({ context, mediaSize }) => {
      context.font = font()
      context.textBaseline = 'middle'
      context.lineWidth = 1
      const row = Math.round(y) + 0.5
      context.strokeStyle = color
      context.setLineDash(bar.valid ? [] : [4, 3])
      context.beginPath()
      context.moveTo(0, row)
      context.lineTo(mediaSize.width, row)
      context.stroke()
      context.setLineDash([])
      const width = textWidth(text) + 2 * PADDING
      const left = this.chart!.timeScale().width() - MARGIN - width
      const top = Math.round(y - HEIGHT / 2)
      context.beginPath()
      context.roundRect(left + 0.5, top + 0.5, width, HEIGHT, HEIGHT / 2)
      if (bar.valid) {
        context.fillStyle = color
        context.fill()
        context.fillStyle = this.colors.text
      } else {
        context.fillStyle = this.colors.background
        context.fill()
        context.stroke()
        context.fillStyle = color
      }
      context.fillText(text, left + PADDING, top + HEIGHT / 2 + 1)
    })
  }
}
