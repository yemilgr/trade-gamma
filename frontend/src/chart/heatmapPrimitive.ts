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
  wallSize,
  type HeatView,
  type Ramp,
  type Sample,
  type Wall,
  type WallOptions,
} from '../liquidity.ts'
import { DEFAULT_THEME, themeOf } from '../theme.ts'

type Target = Parameters<IPrimitivePaneRenderer['draw']>[0]

// The colors of the ramp are cached by intensity, to this many steps
const COLOR_STEPS = 100

// A wall is a bar this high, and never narrower, in pixels
const WALL_HEIGHT = 4
const MIN_WALL_WIDTH = 2
// An alive wall's size: its font, its line's height, the space either side of
// it, and its gap from the bar or the strip, in pixels
const SIZE_FONT = "10px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
const SIZE_HEIGHT = 12
const SIZE_PADDING = 2
const SIZE_GAP = 4

// Where an alive wall's size goes: from x, right of the end of its bar, at its
// price's y, its text reaching limit at most, left of the strip
type SizeLabel = { size: number; x: number; y: number; limit: number }

/**
 * The liquidity map: behind the candles, over the gamma zones, cut off at the
 * bars' strip, the book's samples as their walls (a bar at each wall's price
 * for as long as it was held) or as points (the heatmap of every level). An
 * alive wall's size goes over the candles, at the right of its bar. It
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
  private walls: readonly Wall[] | null = null
  // The alive walls' sizes as the walls were last drawn: the map's view (at
  // the bottom) fills them, and the sizes' view (normal, so drawn after it in
  // the same frame) draws them over the candles, under what's attached later
  private sizes: SizeLabel[] = []
  private candleTimes: readonly number[] = []
  private interval = 0
  private colors: string[] = []
  private ramp: Ramp = themeOf(DEFAULT_THEME).ramp
  private chart: IChartApi | null = null
  private series: ISeriesApi<SeriesType, Time> | null = null
  private requestUpdate: (() => void) | null = null
  private readonly views: readonly IPrimitivePaneView[]
  // The width, in CSS pixels, of the bars' strip at the right of a pane this wide
  private readonly stripWidth: (paneWidth: number) => number
  // The colors of an alive wall's size and of what's behind it
  private sizeColor: string
  private background: string

  constructor(stripWidth: (paneWidth: number) => number, sizeColor: string, background: string) {
    this.stripWidth = stripWidth
    this.sizeColor = sizeColor
    this.background = background
    this.views = [
      { zOrder: () => 'bottom', renderer: () => ({ draw: (t) => this.draw(t) }) },
      { zOrder: () => 'normal', renderer: () => ({ draw: (t) => this.drawSizes(t) }) },
    ]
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

  /** The theme's ramp; the cached colors are of the last. */
  setRamp(ramp: Ramp) {
    this.ramp = ramp
    this.colors = []
    this.requestUpdate?.()
  }

  /** The colors of an alive wall's size and of what's behind it, from the theme. */
  setLabelColors(sizeColor: string, background: string) {
    this.sizeColor = sizeColor
    this.background = background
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
    return (this.colors[step] ??= heatColor(step / COLOR_STEPS, this.ramp))
  }

  private draw(target: Target) {
    const { chart, series } = this
    this.sizes = []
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
      if (wall.alive) this.sizes.push({ size: wall.size, x: right + SIZE_GAP, y, limit: area.right - SIZE_GAP })
    }
  }

  // The alive walls' sizes, over the candles, each over the color behind the
  // map: right of its bar, or against the strip if it won't fit. Of two that
  // would overlap, the larger wall's
  private drawSizes(target: Target) {
    if (this.sizes.length === 0) return
    target.useMediaCoordinateSpace(({ context }) => {
      context.font = SIZE_FONT
      context.textBaseline = 'middle'
      const drawn: number[] = []
      for (const { size, x, y, limit } of [...this.sizes].sort((a, b) => b.size - a.size)) {
        if (drawn.some((other) => Math.abs(other - y) < SIZE_HEIGHT)) continue
        drawn.push(y)
        const text = wallSize(size)
        const width = context.measureText(text).width
        const left = Math.min(x, limit - width)
        context.fillStyle = this.background
        context.fillRect(left - SIZE_PADDING, y - SIZE_HEIGHT / 2, width + 2 * SIZE_PADDING, SIZE_HEIGHT)
        context.fillStyle = this.sizeColor
        context.fillText(text, left, y)
      }
    })
  }
}
