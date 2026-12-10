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
import type { HeldEntry } from '../orderLines.ts'
import { anchorReporter, type EntryAnchor } from './entryAnchor.ts'

type Target = Parameters<IPrimitivePaneRenderer['draw']>[0]

// How far the shade reaches from the entry, in CSS pixels whatever the zoom
export const REACH = 48
// Its opacity at the entry (0x40 of 0xff); it fades to none
const ALPHA = '40'

/** Where the shade fades out from an entry at y: above it for a long, below for a short. */
export function fadeEnd(y: number, long: boolean): number {
  return long ? y - REACH : y + REACH
}

/**
 * The held position's entry shaded towards its profit, as TWS does: a gradient
 * across the pane, strongest at the average entry price, under the candles.
 */
export class EntryZonePrimitive implements ISeriesPrimitive<Time> {
  private entry: HeldEntry | null = null
  private series: ISeriesApi<SeriesType, Time> | null = null
  private chart: IChartApi | null = null
  private anchor = anchorReporter(null)
  private requestUpdate: (() => void) | null = null
  private readonly views: readonly IPrimitivePaneView[]
  private color: string

  /** `color`: the profit's, as `#rrggbb`. */
  constructor(color: string) {
    this.color = color
    this.views = [{ zOrder: () => 'bottom', renderer: () => ({ draw: (t) => this.draw(t) }) }]
  }

  setColor(color: string) {
    this.color = color
    this.requestUpdate?.()
  }

  /** Shade from this entry, or not at all. */
  setEntry(entry: HeldEntry | null) {
    this.entry = entry
    this.requestUpdate?.()
  }

  /** Told where the entry is when it moves, so the page's TP and SL follow pans and zooms. */
  setAnchorListener(listener: ((anchor: EntryAnchor | null) => void) | null) {
    this.anchor = anchorReporter(listener)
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
    const { series, entry, chart } = this
    if (series && chart) this.anchor(series, chart, entry?.price ?? null)
    if (!series || !entry) return
    const y = series.priceToCoordinate(entry.price)
    if (y === null) return
    const end = fadeEnd(y, entry.long)
    target.useMediaCoordinateSpace(({ context, mediaSize }) => {
      const gradient = context.createLinearGradient(0, y, 0, end)
      gradient.addColorStop(0, `${this.color}${ALPHA}`)
      gradient.addColorStop(1, `${this.color}00`)
      context.fillStyle = gradient
      context.fillRect(0, Math.min(y, end), mediaSize.width, REACH)
    })
  }
}
