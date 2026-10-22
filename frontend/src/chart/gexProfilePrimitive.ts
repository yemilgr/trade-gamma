import type {
  AutoscaleInfo,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  SeriesAttachedParameter,
  SeriesType,
  Time,
} from 'lightweight-charts'
import type { ProfileBar } from '../types.ts'

type Target = Parameters<IPrimitivePaneRenderer['draw']>[0]

export type GexProfileColors = { positive: string; negative: string; axis: string }

// Gap, in pixels, between the longest bar and the edge of the chart
const EDGE_MARGIN = 8
// A bar's thickness, as a share of the space between strikes
const THICKNESS = 0.7

/** The smallest gap between consecutive strikes, which are in order. */
function strikeGap(bars: ProfileBar[]): number | null {
  let gap: number | null = null
  for (let i = 1; i < bars.length; i++) {
    const step = bars[i].strike - bars[i - 1].strike
    if (gap === null || step < gap) gap = step
  }
  return gap
}

/**
 * The GEX profile over a series' chart: a bar per strike out of a vertical
 * axis fixed at the centre, positive ones to the right and negative ones to
 * the left, over the candles. Bars sit at their strike on the series' price
 * scale, so they follow its zoom and scroll.
 */
export class GexProfilePrimitive implements ISeriesPrimitive<Time> {
  private bars: ProfileBar[] = []
  private longest = 0
  private gap: number | null = null
  private series: ISeriesApi<SeriesType, Time> | null = null
  private requestUpdate: (() => void) | null = null
  private readonly views: readonly IPrimitivePaneView[]
  private readonly colors: GexProfileColors

  constructor(colors: GexProfileColors) {
    this.colors = colors
    this.views = [{ renderer: () => ({ draw: (target) => this.draw(target) }) }]
  }

  /** Draw these bars, in strike order, instead of the last ones. */
  setBars(bars: ProfileBar[]) {
    this.bars = bars
    // Lengths are relative to the longest bar
    this.longest = Math.max(0, ...bars.map((bar) => Math.abs(bar.net)))
    this.gap = strikeGap(bars)
    this.requestUpdate?.()
  }

  attached({ series, requestUpdate }: SeriesAttachedParameter<Time>) {
    this.series = series
    this.requestUpdate = requestUpdate
  }

  detached() {
    this.series = null
    this.requestUpdate = null
  }

  paneViews() {
    return this.views
  }

  /** The price scale reaches every strike, not just the candles. */
  autoscaleInfo(): AutoscaleInfo | null {
    if (!this.bars.length) return null
    const [first, last] = [this.bars[0], this.bars[this.bars.length - 1]]
    return { priceRange: { minValue: first.strike, maxValue: last.strike } }
  }

  private draw(target: Target) {
    const series = this.series
    if (!series) return
    target.useBitmapCoordinateSpace((scope) => {
      const { context, bitmapSize, horizontalPixelRatio, verticalPixelRatio } = scope
      const centre = Math.round(bitmapSize.width / 2)
      context.fillStyle = this.colors.axis
      context.fillRect(centre, 0, Math.max(1, Math.floor(horizontalPixelRatio)), bitmapSize.height)
      if (!this.longest) return

      const reach = centre - EDGE_MARGIN * horizontalPixelRatio
      const thickness = this.thickness(series) * verticalPixelRatio
      for (const bar of this.bars) {
        const y = series.priceToCoordinate(bar.strike)
        if (y === null || bar.net === 0) continue
        const length = Math.max(1, Math.round((Math.abs(bar.net) / this.longest) * reach))
        const top = Math.round(y * verticalPixelRatio - thickness / 2)
        context.fillStyle = bar.net > 0 ? this.colors.positive : this.colors.negative
        context.fillRect(bar.net > 0 ? centre : centre - length, top, length, Math.round(thickness))
      }
    })
  }

  /** A bar's thickness in pixels: most of the space between strikes. */
  private thickness(series: ISeriesApi<SeriesType, Time>): number {
    const first = this.bars[0].strike
    const a = series.priceToCoordinate(first)
    const b = this.gap === null ? null : series.priceToCoordinate(first + this.gap)
    if (a === null || b === null) return 1
    return Math.max(1, Math.abs(b - a) * THICKNESS)
  }
}
