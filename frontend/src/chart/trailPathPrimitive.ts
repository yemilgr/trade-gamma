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
import type { PathPoint } from '../trail.ts'

type Target = Parameters<IPrimitivePaneRenderer['draw']>[0]

/** A trail's path on the chart's candles (trail.ts's placePath). */
export type PlacedPath = { points: readonly PathPoint[] }

/** Managed Trails (spec 74): the stepped path each stop has taken, under its line, in the stop color. */
export class TrailPathPrimitive implements ISeriesPrimitive<Time> {
  private paths: readonly PlacedPath[] = []
  private series: ISeriesApi<SeriesType, Time> | null = null
  private chart: IChartApi | null = null
  private requestUpdate: (() => void) | null = null
  private color: string
  private readonly views: readonly IPrimitivePaneView[]

  constructor(color: string) {
    this.color = color
    this.views = [{ zOrder: () => 'top', renderer: () => ({ draw: (target) => this.draw(target) }) }]
  }

  setColor(color: string) {
    this.color = color
    this.requestUpdate?.()
  }

  /** Draw these paths instead of the last ones. */
  setPaths(paths: readonly PlacedPath[]) {
    this.paths = paths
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
    if (!series || !chart || this.paths.length === 0) return
    target.useMediaCoordinateSpace(({ context }) => {
      context.strokeStyle = this.color
      context.lineWidth = 1
      context.globalAlpha = 0.7
      for (const { points } of this.paths) {
        context.beginPath()
        let started = false
        for (const point of points) {
          const x = chart.timeScale().timeToCoordinate(point.time as Time)
          const y = series.priceToCoordinate(point.price)
          if (x === null || y === null) continue
          if (started) context.lineTo(x, y)
          else context.moveTo(x, y)
          started = true
        }
        context.stroke()
      }
      context.globalAlpha = 1
    })
  }
}
