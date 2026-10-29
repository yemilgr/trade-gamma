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
import type { MapMode } from '../layers.ts'
import {
  heatColor,
  heatmap,
  MIN_INTENSITY,
  sampleSeconds,
  timeX,
  WALL_OPTIONS,
  walls,
  type HeatView,
  type Sample,
  type Wall,
  type WallOptions,
} from '../liquidity.ts'

type Target = Parameters<IPrimitivePaneRenderer['draw']>[0]

// The colors of the ramp are cached by intensity, to this many steps
const COLOR_STEPS = 100

// A wall is a bar this high, and never narrower, in pixels
const WALL_HEIGHT = 4
const MIN_WALL_WIDTH = 2

/**
 * The liquidity map: behind the candles, over the gamma zones, cut off at the
 * bars' strip, the book's samples as their walls (a bar at each wall's price
 * for as long as it was held) or as points (the heatmap of every level). It
 * follows the chart's zoom and scroll, and gives the price scale nothing (no
 * autoscaleInfo): the strikes still set it.
 */
export class HeatmapPrimitive implements ISeriesPrimitive<Time> {
  private samples: readonly Sample[] = []
  private sampleSeconds = 2
  private minIntensity = MIN_INTENSITY
  private mode: MapMode = 'walls'
  private wallOptions = WALL_OPTIONS
  // The walls of the samples with these options, worked out when first drawn
  private walls: Wall[] | null = null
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
    this.walls = null
    this.requestUpdate?.()
  }

  /** Draw the samples as their walls, or as points. */
  setMode(mode: MapMode) {
    this.mode = mode
    this.requestUpdate?.()
  }

  /** A wall's size is from floor times the scale, held minSeconds at least. */
  setWallOptions(options: WallOptions) {
    this.wallOptions = options
    this.walls = null
    this.requestUpdate?.()
  }

  /** Paint no point under this intensity. */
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
      if (this.mode === 'walls') this.drawWalls(context, view)
      else this.drawPoints(context, view)
    })
  }

  private drawPoints(context: CanvasRenderingContext2D, view: HeatView) {
    for (const cell of heatmap(this.samples, view, this.minIntensity)) {
      context.fillStyle = this.color(cell.intensity)
      context.fillRect(cell.x, cell.y, cell.w, cell.h)
    }
  }

  private drawWalls(context: CanvasRenderingContext2D, { xOf, yOf, area }: HeatView) {
    this.walls ??= walls(this.samples, this.wallOptions)
    for (const wall of this.walls) {
      const y = yOf(wall.price)
      const from = xOf(wall.start)
      const to = xOf(wall.end)
      if (y === null || from === null || to === null) continue
      const left = Math.max(from, area.left)
      const right = Math.min(Math.max(to, from + MIN_WALL_WIDTH), area.right)
      const top = Math.max(y - WALL_HEIGHT / 2, area.top)
      const bottom = Math.min(y + WALL_HEIGHT / 2, area.bottom)
      if (right <= left || bottom <= top) continue
      context.fillStyle = this.color(wall.intensity)
      context.fillRect(left, top, right - left, bottom - top)
    }
  }
}
