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
import { bubbleKind, bubbleRadius, timeX, type Bubbles, type Group } from '../liquidity.ts'

type Target = Parameters<IPrimitivePaneRenderer['draw']>[0]

// The colors of the bubbles by side; off exchange is outlined in gray only
export type BubbleColors = { buy: string; sell: string; mid: string; off: string }

// Where a bubble was last drawn, in CSS pixels from the pane's top left
type DrawnBubble = { group: Group; x: number; y: number; radius: number }

/**
 * The bubbles of a session's largest groups of trades: a circle at the
 * group's time and mean price, its area its volume, over the candles and
 * cut off at the bars' strip. They follow the chart's zoom and scroll.
 */
export class BubblesPrimitive implements ISeriesPrimitive<Time> {
  private bubbles: Bubbles = { groups: [], maxVolume: 0 }
  private colors: BubbleColors = { buy: '', sell: '', mid: '', off: '' }
  private candleTimes: readonly number[] = []
  private interval = 0
  private drawn: DrawnBubble[] = []
  // The right edge, in CSS pixels, of where they're drawn
  private reach = 0
  private chart: IChartApi | null = null
  private series: ISeriesApi<SeriesType, Time> | null = null
  private requestUpdate: (() => void) | null = null
  private readonly views: readonly IPrimitivePaneView[]
  // The width, in CSS pixels, of the bars' strip at the right of a pane this wide
  private readonly stripWidth: (paneWidth: number) => number

  constructor(stripWidth: (paneWidth: number) => number) {
    this.stripWidth = stripWidth
    this.views = [{ zOrder: () => 'top', renderer: () => ({ draw: (t) => this.draw(t) }) }]
  }

  /** Draw these bubbles (visibleBubbles: the large ones first), in these colors. */
  setBubbles(bubbles: Bubbles, colors: BubbleColors) {
    this.bubbles = bubbles
    this.colors = colors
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

  /** The group of the bubble at a point of the pane, in CSS pixels, as last drawn: the topmost. */
  bubbleAt(x: number, y: number): Group | null {
    if (x > this.reach) return null
    for (let i = this.drawn.length - 1; i >= 0; i--) {
      const bubble = this.drawn[i]
      if (Math.hypot(x - bubble.x, y - bubble.y) <= bubble.radius) return bubble.group
    }
    return null
  }

  private draw(target: Target) {
    const { chart, series } = this
    this.drawn = []
    if (!chart || !series || !this.interval || this.bubbles.groups.length === 0) return
    const timeScale = chart.timeScale()
    const axis = {
      times: this.candleTimes,
      interval: this.interval,
      barSpacing: timeScale.options().barSpacing,
      xOf: (time: number) => timeScale.timeToCoordinate(time as Time),
    }
    const { groups, maxVolume } = this.bubbles

    target.useBitmapCoordinateSpace(({ context, bitmapSize, horizontalPixelRatio, verticalPixelRatio }) => {
      // Only over the candles, not the bars' strip
      const width = bitmapSize.width / horizontalPixelRatio
      context.save()
      context.beginPath()
      this.reach = width - this.stripWidth(width)
      context.rect(0, 0, this.reach * horizontalPixelRatio, bitmapSize.height)
      context.clip()
      for (const group of groups) {
        const x = timeX(group.time, axis)
        const y = series.priceToCoordinate(group.price)
        if (x === null || y === null) continue
        const radius = bubbleRadius(group.volume, maxVolume)
        context.beginPath()
        context.ellipse(
          x * horizontalPixelRatio,
          y * verticalPixelRatio,
          radius * horizontalPixelRatio,
          radius * verticalPixelRatio,
          0,
          0,
          2 * Math.PI,
        )
        const kind = bubbleKind(group)
        if (kind === 'off') {
          context.lineWidth = horizontalPixelRatio
          context.strokeStyle = this.colors.off
          context.stroke()
        } else {
          context.fillStyle = this.colors[kind]
          context.fill()
        }
        this.drawn.push({ group, x, y, radius })
      }
      context.restore()
    })
  }
}
