import type {
  IChartApi,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesPrimitive,
  SeriesAttachedParameter,
  Time,
} from 'lightweight-charts'

type Target = Parameters<IPrimitivePaneRenderer['draw']>[0]

/**
 * A vertical line across a series' chart at a time, the moment of the
 * profile shown when it's not the live one. It follows the time scale's zoom
 * and scroll.
 */
export class SnapshotLinePrimitive implements ISeriesPrimitive<Time> {
  private time: Time | null = null
  private chart: IChartApi | null = null
  private requestUpdate: (() => void) | null = null
  private readonly views: readonly IPrimitivePaneView[]
  private color: string

  constructor(color: string) {
    this.color = color
    this.views = [{ zOrder: () => 'top', renderer: () => ({ draw: (t) => this.draw(t) }) }]
  }

  /** The line's color, from the theme. */
  setColor(color: string) {
    this.color = color
    this.requestUpdate?.()
  }

  /** Draw the line at this candle's time, or none. */
  setTime(time: Time | null) {
    this.time = time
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
    const { chart, time } = this
    if (!chart || time === null) return
    const x = chart.timeScale().timeToCoordinate(time)
    if (x === null) return
    target.useMediaCoordinateSpace(({ context, mediaSize }) => {
      context.strokeStyle = this.color
      context.lineWidth = 1
      context.setLineDash([4, 4])
      context.beginPath()
      context.moveTo(Math.round(x) + 0.5, 0)
      context.lineTo(Math.round(x) + 0.5, mediaSize.height)
      context.stroke()
    })
  }
}
