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
import type { IndicatorLayers } from '../indicatorLayers.ts'
import {
  INDICATORS,
  withLiveCandle,
  type Indicator,
  type IndicatorId,
  type Segment,
} from '../indicators.ts'
import type { Candle } from '../types.ts'

type Target = Parameters<IPrimitivePaneRenderer['draw']>[0]

// An indicator on, with its color and its stretches over the candles
type Line = { indicator: Indicator; color: string; segments: Segment[] }

/**
 * The indicators on, as thin lines over the candles and under the bubbles,
 * cut off at the bars' strip, each stretch apart; and each one's last value
 * on the price axis, with its title, in its color. They follow the chart's
 * zoom and scroll, and give the price scale nothing (no autoscaleInfo): a
 * moving average far from the price doesn't squash the candles.
 */
export class IndicatorsPrimitive implements ISeriesPrimitive<Time> {
  private candles: readonly Candle[] = []
  private on: IndicatorLayers | null = null
  private colors: Partial<Record<IndicatorId, string>> = {}
  private lines: Line[] = []
  private axisViews: ISeriesPrimitiveAxisView[] = []
  private chart: IChartApi | null = null
  private series: ISeriesApi<SeriesType, Time> | null = null
  private requestUpdate: (() => void) | null = null
  private readonly views: readonly IPrimitivePaneView[]
  // The width, in CSS pixels, of the bars' strip at the right of a pane this wide
  private readonly stripWidth: (paneWidth: number) => number
  // The labels' text color, over each indicator's own
  private readonly labelText: string

  constructor(stripWidth: (paneWidth: number) => number, labelText: string) {
    this.stripWidth = stripWidth
    this.labelText = labelText
    this.views = [{ renderer: () => ({ draw: (t) => this.draw(t) }) }]
  }

  /** The candles on the chart, in time order, as loaded. */
  setCandles(candles: readonly Candle[]) {
    this.candles = candles
    this.recompute()
  }

  /** A live candle: the one in progress, or a new one. */
  updateCandle(candle: Candle) {
    this.candles = withLiveCandle(this.candles, candle)
    this.recompute()
  }

  /** Which indicators to draw, and in which colors. */
  setIndicators(on: IndicatorLayers, colors: Record<IndicatorId, string>) {
    this.on = on
    this.colors = colors
    this.recompute()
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

  // All of it again on each change: at most ~7,800 candles (20 sessions at 1m)
  private recompute() {
    const { on, candles } = this
    this.lines = INDICATORS.filter(({ id }) => on?.[id])
      .map((indicator) => ({
        indicator,
        color: this.colors[indicator.id] ?? '',
        segments: indicator.segments(candles),
      }))
      .filter((line) => line.segments.length > 0)
    this.axisViews = this.lines.map((line) => this.axisView(line))
    this.requestUpdate?.()
  }

  // The last value of the last stretch, titled: `20 763.53`
  private axisView({ indicator, color, segments }: Line): ISeriesPrimitiveAxisView {
    const value = segments.at(-1)!.at(-1)!.value
    return {
      coordinate: () => this.series?.priceToCoordinate(value) ?? -1,
      text: () => `${indicator.title} ${this.series?.priceFormatter().format(value) ?? value}`,
      textColor: () => this.labelText,
      backColor: () => color,
      visible: () => this.series?.priceToCoordinate(value) != null,
    }
  }

  private draw(target: Target) {
    const { chart, series } = this
    if (!chart || !series || this.lines.length === 0) return
    const timeScale = chart.timeScale()
    target.useMediaCoordinateSpace(({ context, mediaSize }) => {
      // Only over the candles, not the bars' strip
      const reach = mediaSize.width - this.stripWidth(mediaSize.width)
      context.save()
      context.beginPath()
      context.rect(0, 0, reach, mediaSize.height)
      context.clip()
      context.lineWidth = 1
      context.lineJoin = 'round'
      for (const { color, segments } of this.lines) {
        context.strokeStyle = color
        for (const segment of segments) {
          context.beginPath()
          let started = false
          for (const point of segment) {
            const x = timeScale.timeToCoordinate(point.time as Time)
            const y = series.priceToCoordinate(point.value)
            if (x === null || y === null) continue
            if (started) context.lineTo(x, y)
            else context.moveTo(x, y)
            started = true
          }
          context.stroke()
        }
      }
      context.restore()
    })
  }
}
