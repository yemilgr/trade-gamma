import type { IChartApi, ISeriesApi, SeriesType, Time } from 'lightweight-charts'

/** Where an entry is on the pane, in CSS pixels, and the pane's height. */
export type EntryAnchor = { y: number; height: number }

/** Tells a listener where a price is on the pane, each time that changes; called on each draw. */
export function anchorReporter(listener: ((anchor: EntryAnchor | null) => void) | null) {
  let last: EntryAnchor | null = null
  return (series: ISeriesApi<SeriesType, Time>, chart: IChartApi, price: number | null) => {
    if (!listener) return
    const y = price === null ? null : series.priceToCoordinate(price)
    const anchor = y === null ? null : { y: Math.round(y), height: chart.paneSize().height }
    if (anchor === last || (anchor && last && anchor.y === last.y && anchor.height === last.height)) return
    last = anchor
    listener(anchor)
  }
}
