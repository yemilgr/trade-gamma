import type {
  IChartApi,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesPrimitive,
  Logical,
  SeriesAttachedParameter,
  Time,
} from 'lightweight-charts'

type Target = Parameters<IPrimitivePaneRenderer['draw']>[0]

/**
 * A vertical line between each session and the next, behind the candles:
 * halfway between the last candle of one and the first of the other. It
 * follows the time scale's zoom and scroll.
 */
export class SessionLinesPrimitive implements ISeriesPrimitive<Time> {
  private starts: readonly number[] = []
  private chart: IChartApi | null = null
  private requestUpdate: (() => void) | null = null
  private readonly views: readonly IPrimitivePaneView[]
  private color: string

  constructor(color: string) {
    this.color = color
    this.views = [{ zOrder: () => 'bottom', renderer: () => ({ draw: (t) => this.draw(t) }) }]
  }

  /** The line's color, from the theme. */
  setColor(color: string) {
    this.color = color
    this.requestUpdate?.()
  }

  /** Draw a line before each of these candles, by their index in the series. */
  setStarts(starts: readonly number[]) {
    this.starts = starts
    this.requestUpdate?.()
  }

  attached({ chart, requestUpdate }: SeriesAttachedParameter<Time>) {
    this.chart = chart
    this.requestUpdate = requestUpdate
  }

  detached() {
    this.chart = null
    this.requestUpdate = null
  }

  paneViews() {
    return this.views
  }

  private draw(target: Target) {
    const { chart, starts } = this
    if (!chart || !starts.length) return
    const timeScale = chart.timeScale()
    target.useMediaCoordinateSpace(({ context, mediaSize }) => {
      context.strokeStyle = this.color
      context.lineWidth = 1
      context.setLineDash([3, 3])
      context.beginPath()
      for (const start of starts) {
        // Halfway between the two candles, whatever their spacing. By their
        // own coordinates: Lightweight Charts gives 0 for a fractional logical
        const before = timeScale.logicalToCoordinate((start - 1) as Logical)
        const after = timeScale.logicalToCoordinate(start as Logical)
        if (before === null || after === null) continue
        const x = (before + after) / 2
        if (x < 0 || x > mediaSize.width) continue
        context.moveTo(Math.round(x) + 0.5, 0)
        context.lineTo(Math.round(x) + 0.5, mediaSize.height)
      }
      context.stroke()
    })
  }
}
