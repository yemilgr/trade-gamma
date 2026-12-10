import type {
  IChartApi,
  ISeriesApi,
  ISeriesPrimitive,
  SeriesAttachedParameter,
  SeriesType,
  Time,
} from 'lightweight-charts'

/** Where an entry is on the pane, in CSS pixels, and the pane's height. */
export type EntryAnchor = { y: number; height: number }

type Listener = (anchor: EntryAnchor | null) => void

/** A primitive that tells the page where an entry is on the pane, for the HTML it puts there. */
export class AnchoredPrimitive implements ISeriesPrimitive<Time> {
  protected series: ISeriesApi<SeriesType, Time> | null = null
  protected chart: IChartApi | null = null
  protected requestUpdate: (() => void) | null = null
  private listener: Listener | null = null
  private told: EntryAnchor | null = null

  /** Told where the entry is when it moves, so the page's HTML follows pans and zooms. */
  setAnchorListener(listener: Listener | null) {
    this.listener = listener
    this.told = null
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

  /** To call on each draw, with the entry's price, null with none. */
  protected reportAnchor(price: number | null) {
    const { series, chart, listener, told } = this
    if (!series || !chart || !listener) return
    const y = price === null ? null : series.priceToCoordinate(price)
    const anchor = y === null ? null : { y: Math.round(y), height: chart.paneSize().height }
    if (anchor === told || (anchor && told && anchor.y === told.y && anchor.height === told.height)) return
    this.told = anchor
    listener(anchor)
  }
}
