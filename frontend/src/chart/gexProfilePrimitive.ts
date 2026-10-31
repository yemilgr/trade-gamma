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

// The share of the pane's width the bars' strip takes at its right edge, and
// the least it takes, in pixels
const STRIP_SHARE = 0.25
const MIN_STRIP_WIDTH = 120
// Gap, in pixels, between the longest bar and the strip's left edge
const EDGE_MARGIN = 8
// A bar's thickness, in pixels
const THICKNESS = 4
// The most of the space between strikes a bar takes, so close ones don't merge
const MAX_GAP_SHARE = 0.7
// The thickness, in pixels, of the bars of the 1st expiration's major levels,
// and the most of the space between strikes they take: all of it, so they
// still stand out from the others when the strikes are close
const MAJOR_THICKNESS = 7
const MAJOR_GAP_SHARE = 1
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

/** The strikes of the 1st expiration's major levels (VOL+ 0DTE and VOL− 0DTE):
 * the first bar with the largest positive net and the first with the most
 * negative one, as the backend picks them; none for a sign no bar has. */
export function majorStrikes(bars: ProfileBar[]): {
  positive: number | null
  negative: number | null
} {
  let top: ProfileBar | null = null
  let bottom: ProfileBar | null = null
  for (const bar of bars) {
    if (bar.net > 0 && (top === null || bar.net > top.net)) top = bar
    if (bar.net < 0 && (bottom === null || bar.net < bottom.net)) bottom = bar
  }
  return { positive: top?.strike ?? null, negative: bottom?.strike ?? null }
}

/** The width, in CSS pixels, of the strip the bars take at the right of a pane this wide. */
function fullStripWidth(paneWidth: number): number {
  return Math.min(paneWidth, Math.max(paneWidth * STRIP_SHARE, MIN_STRIP_WIDTH))
}

/**
 * The GEX profile beside a series' chart, like a volume profile: a bar per
 * strike out of the pane's right edge, positive and negative ones alike
 * growing to the left, in a strip of their own. Bars sit at their strike on
 * the series' price scale, so they follow its zoom and scroll. The two of the
 * major levels are thicker than the rest, drawn over them. Hidden, it draws
 * nothing, takes no strip and gives the price scale nothing.
 */
export class GexProfilePrimitive implements ISeriesPrimitive<Time> {
  private shown = true
  private bars: ProfileBar[] = []
  private colors: BarColors = { positive: '', negative: '' }
  private longest = 0
  private gap: number | null = null
  private majors: number[] = []
  private drawn: DrawnBar[] = []
  private series: ISeriesApi<SeriesType, Time> | null = null
  private requestUpdate: (() => void) | null = null
  private readonly views: readonly IPrimitivePaneView[]

  constructor() {
    this.views = [{ renderer: () => ({ draw: (target) => this.draw(target) }) }]
  }

  /** Draw these bars, in strike order and in these colors, instead of the last ones. */
  setBars(bars: ProfileBar[], colors: BarColors) {
    this.bars = bars
    this.colors = colors
    // Lengths are relative to the longest bar
    this.longest = Math.max(0, ...bars.map((bar) => Math.abs(bar.net)))
    this.gap = strikeGap(bars)
    const { positive, negative } = majorStrikes(bars)
    this.majors = [positive, negative].filter((strike) => strike !== null)
    this.requestUpdate?.()
  }

  /** Show the bars, or hide them and give their strip to the candles. */
  setShown(shown: boolean) {
    this.shown = shown
    if (!shown) this.drawn = []
    this.requestUpdate?.()
  }

  /** The width, in CSS pixels, of the strip the bars take at the right of a pane this wide: none while hidden. */
  stripWidth(paneWidth: number): number {
    return this.shown ? fullStripWidth(paneWidth) : 0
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
    // From the last drawn, on top: the major levels' bars
    const hit = this.drawn.findLast(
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
    if (!this.shown || !this.bars.length) return null
    const [first, last] = [this.bars[0], this.bars[this.bars.length - 1]]
    return { priceRange: { minValue: first.strike, maxValue: last.strike } }
  }

  private draw(target: Target) {
    const series = this.series
    if (!series) return
    this.drawn = []
    target.useBitmapCoordinateSpace((scope) => {
      const { context, bitmapSize, horizontalPixelRatio, verticalPixelRatio } = scope
      if (!this.shown || !this.longest) return

      const edge = bitmapSize.width
      const strip = fullStripWidth(bitmapSize.width / horizontalPixelRatio)
      const reach = Math.max(0, strip - EDGE_MARGIN) * horizontalPixelRatio
      const thickness = this.thickness(series)
      // The major levels' bars last, so they're over any they touch
      const isMajor = (bar: ProfileBar) => this.majors.includes(bar.strike)
      const ordered = [...this.bars.filter((bar) => !isMajor(bar)), ...this.bars.filter(isMajor)]
      for (const bar of ordered) {
        const y = series.priceToCoordinate(bar.strike)
        if (y === null || bar.net === 0) continue
        const barThickness = (isMajor(bar) ? thickness.major : thickness.normal) * verticalPixelRatio
        const length = Math.max(1, Math.round((Math.abs(bar.net) / this.longest) * reach))
        const top = Math.round(y * verticalPixelRatio - barThickness / 2)
        const left = edge - length
        const height = Math.round(barThickness)
        // Rounded at the outer, left end only: the end on the edge stays square
        const radius = Math.min(CORNER_RADIUS * horizontalPixelRatio, height / 2, length)
        const corners = [radius, 0, 0, radius]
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

  /** The bars' thickness in pixels, the major levels' and the others': fixed,
   * unless the strikes are closer than that; a major one never thinner. */
  private thickness(series: ISeriesApi<SeriesType, Time>): { normal: number; major: number } {
    const first = this.bars[0].strike
    const a = series.priceToCoordinate(first)
    const b = this.gap === null ? null : series.priceToCoordinate(first + this.gap)
    if (a === null || b === null) return { normal: THICKNESS, major: MAJOR_THICKNESS }
    const gap = Math.abs(b - a)
    const normal = Math.max(1, Math.min(THICKNESS, gap * MAX_GAP_SHARE))
    return { normal, major: Math.max(normal, Math.min(MAJOR_THICKNESS, gap * MAJOR_GAP_SHARE)) }
  }
}
