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

export type BarColors = { positive: string; negative: string }

// Gap, in pixels, between the longest bar and the edge of the chart
const EDGE_MARGIN = 8
// A bar's thickness, in pixels
const THICKNESS = 4
// The most of the space between strikes a bar takes, so close ones don't merge
const MAX_GAP_SHARE = 0.7
// Radius, in pixels, of the corners at a bar's outer end
const CORNER_RADIUS = 2
// How far, in pixels, the pointer can be off a bar and still be on it
const HIT_SLOP = 2

// Where a bar was last drawn, in CSS pixels from the pane's top left
type DrawnBar = { bar: ProfileBar; left: number; top: number; right: number; bottom: number }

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
  private colors: BarColors = { positive: '', negative: '' }
  private longest = 0
  private gap: number | null = null
  private drawn: DrawnBar[] = []
  private series: ISeriesApi<SeriesType, Time> | null = null
  private requestUpdate: (() => void) | null = null
  private readonly views: readonly IPrimitivePaneView[]
  private readonly axis: string

  constructor(axis: string) {
    this.axis = axis
    this.views = [{ renderer: () => ({ draw: (target) => this.draw(target) }) }]
  }

  /** Draw these bars, in strike order and in these colors, instead of the last ones. */
  setBars(bars: ProfileBar[], colors: BarColors) {
    this.bars = bars
    this.colors = colors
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

  /** The bar at a point of the pane, in CSS pixels, as last drawn. */
  barAt(x: number, y: number): ProfileBar | null {
    const hit = this.drawn.find(
      (drawn) =>
        x >= drawn.left - HIT_SLOP &&
        x <= drawn.right + HIT_SLOP &&
        y >= drawn.top - HIT_SLOP &&
        y <= drawn.bottom + HIT_SLOP,
    )
    return hit?.bar ?? null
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
    this.drawn = []
    target.useBitmapCoordinateSpace((scope) => {
      const { context, bitmapSize, horizontalPixelRatio, verticalPixelRatio } = scope
      const centre = Math.round(bitmapSize.width / 2)
      context.fillStyle = this.axis
      context.fillRect(centre, 0, Math.max(1, Math.floor(horizontalPixelRatio)), bitmapSize.height)
      if (!this.longest) return

      const reach = centre - EDGE_MARGIN * horizontalPixelRatio
      const thickness = this.thickness(series) * verticalPixelRatio
      for (const bar of this.bars) {
        const y = series.priceToCoordinate(bar.strike)
        if (y === null || bar.net === 0) continue
        const length = Math.max(1, Math.round((Math.abs(bar.net) / this.longest) * reach))
        const top = Math.round(y * verticalPixelRatio - thickness / 2)
        const left = bar.net > 0 ? centre : centre - length
        const height = Math.round(thickness)
        // Rounded at the outer end only: the end on the axis stays square
        const radius = Math.min(CORNER_RADIUS * horizontalPixelRatio, height / 2, length)
        const corners = bar.net > 0 ? [0, radius, radius, 0] : [radius, 0, 0, radius]
        context.fillStyle = bar.net > 0 ? this.colors.positive : this.colors.negative
        context.beginPath()
        context.roundRect(left, top, length, height, corners)
        context.fill()
        this.drawn.push({
          bar,
          left: left / horizontalPixelRatio,
          top: top / verticalPixelRatio,
          right: (left + length) / horizontalPixelRatio,
          bottom: (top + height) / verticalPixelRatio,
        })
      }
    })
  }

  /** A bar's thickness in pixels: fixed, unless the strikes are closer than that. */
  private thickness(series: ISeriesApi<SeriesType, Time>): number {
    const first = this.bars[0].strike
    const a = series.priceToCoordinate(first)
    const b = this.gap === null ? null : series.priceToCoordinate(first + this.gap)
    if (a === null || b === null) return THICKNESS
    return Math.max(1, Math.min(THICKNESS, Math.abs(b - a) * MAX_GAP_SHARE))
  }
}
