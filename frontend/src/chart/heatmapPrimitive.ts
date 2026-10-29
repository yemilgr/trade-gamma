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
import { heatColor, heatmap, MIN_INTENSITY, sampleSeconds, timeX, type Sample } from '../liquidity.ts'

type Target = Parameters<IPrimitivePaneRenderer['draw']>[0]

// The colors of the ramp are cached by intensity, to this many steps
const COLOR_STEPS = 100

/**
 * The liquidity map: the heatmap of the book's samples behind the candles,
 * over the gamma zones, cut off at the bars' strip. It follows the chart's
 * zoom and scroll, and gives the price scale nothing (no autoscaleInfo):
 * the strikes still set it.
 */
export class HeatmapPrimitive implements ISeriesPrimitive<Time> {
  private samples: readonly Sample[] = []
  private sampleSeconds = 2
  private minIntensity = MIN_INTENSITY
  private candleTimes: readonly number[] = []
  private interval = 0
  private colors: string[] = []
  private chart: IChartApi | null = null
  private series: ISeriesApi<SeriesType, Time> | null = null
  private requestUpdate: (() => void) | null = null
  private readonly views: readonly IPrimitivePaneView[]
  // The width, in CSS pixels, of the bars' strip at the right of a pane this wide
  private readonly stripWidth: (paneWidth: number) => number

  constructor(stripWidth: (paneWidth: number) => number) {
    this.stripWidth = stripWidth
    this.views = [{ zOrder: () => 'bottom', renderer: () => ({ draw: (t) => this.draw(t) }) }]
  }

  /** Draw these samples, in time order. */
  setSamples(samples: readonly Sample[]) {
    this.samples = samples
    this.sampleSeconds = sampleSeconds(samples)
    this.requestUpdate?.()
  }

  /** Paint no cell under this intensity. */
  setMinIntensity(minIntensity: number) {
    this.minIntensity = minIntensity
    this.requestUpdate?.()
  }

  /** The candles' start times in Unix seconds, in order, and their length in seconds. */
  setCandles(times: readonly number[], interval: number) {
    this.candleTimes = times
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

  private color(intensity: number): string {
    const step = Math.round(intensity * COLOR_STEPS)
    return (this.colors[step] ??= heatColor(step / COLOR_STEPS))
  }

  private draw(target: Target) {
    const { chart, series } = this
    if (!chart || !series || !this.interval || this.samples.length === 0) return
    const timeScale = chart.timeScale()
    const axis = {
      times: this.candleTimes,
      interval: this.interval,
      barSpacing: timeScale.options().barSpacing,
      xOf: (time: number) => timeScale.timeToCoordinate(time as Time),
    }
    target.useMediaCoordinateSpace(({ context, mediaSize }) => {
      // Only behind the candles, not the bars' strip
      const view = {
        xOf: (time: number) => timeX(time, axis),
        yOf: (price: number) => series.priceToCoordinate(price),
        area: { left: 0, top: 0, right: mediaSize.width - this.stripWidth(mediaSize.width), bottom: mediaSize.height },
        sampleSeconds: this.sampleSeconds,
      }
      const cells = heatmap(this.samples, view, this.minIntensity)
      for (const cell of cells) {
        context.fillStyle = this.color(cell.intensity)
        context.fillRect(cell.x, cell.y, cell.w, cell.h)
      }
    })
  }
}
