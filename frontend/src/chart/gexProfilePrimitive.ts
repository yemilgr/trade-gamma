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

// A metric's bars, and the colors of the segments it gives the profile's bars
export type BarSegments = { bars: ProfileBar[]; colors: BarColors }

// The same, with its net by strike, which picks each segment's color
type Segment = BarSegments & { nets: Map<number, number> }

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

/**
 * The length of each segment of each strike's bar, one per metric given, from
 * the pane's edge outwards. A segment is its net's share of its metric's
 * largest one, so each metric has a scale of its own, and the longest bar is
 * the reach long. A segment with a net is at least 1 long; a strike with none
 * in any metric has no bar.
 */
export function segmentLengths(metrics: ProfileBar[][], reach: number): Map<number, number[]> {
  const shares = new Map<number, number[]>()
  metrics.forEach((bars, metric) => {
    const largest = Math.max(0, ...bars.map((bar) => Math.abs(bar.net)))
    for (const bar of bars) {
      if (!bar.net) continue
      const share = shares.get(bar.strike) ?? metrics.map(() => 0)
      share[metric] = Math.abs(bar.net) / largest
      shares.set(bar.strike, share)
    }
  })

  const total = (share: number[]) => share.reduce((sum, part) => sum + part, 0)
  const longest = Math.max(0, ...[...shares.values()].map(total))
  const lengths = new Map<number, number[]>()
  for (const [strike, share] of shares) {
    // Each segment ends where the shares so far do, so the rounding doesn't add up
    let sum = 0
    let end = 0
    lengths.set(
      strike,
      share.map((part) => {
        if (!part) return 0
        sum += part
        const length = Math.max(1, Math.round((sum / longest) * reach) - end)
        end += length
        return length
      }),
    )
  }
  return lengths
}

/** The width, in CSS pixels, of the strip the bars take at the right of a pane this wide. */
function fullStripWidth(paneWidth: number): number {
  return Math.min(paneWidth, Math.max(paneWidth * STRIP_SHARE, MIN_STRIP_WIDTH))
}

/**
 * The GEX profile beside a series' chart, like a volume profile: a bar per
 * strike out of the pane's right edge, positive and negative ones alike
 * growing to the left, in a strip of their own. A composite bar is two
 * segments, one per metric, each on its metric's own scale. Bars sit at their
 * strike on the series' price scale, so they follow its zoom and scroll. The two of the
 * major levels are thicker than the rest, drawn over them. Hidden, it draws
 * nothing, takes no strip and gives the price scale nothing.
 */
export class GexProfilePrimitive implements ISeriesPrimitive<Time> {
  private shown = true
  private bars: ProfileBar[] = []
  // What each bar is made of, from the pane's edge outwards
  private segments: Segment[] = []
  private gap: number | null = null
  private majors: number[] = []
  private drawn: DrawnBar[] = []
  private series: ISeriesApi<SeriesType, Time> | null = null
  private requestUpdate: (() => void) | null = null
  private readonly views: readonly IPrimitivePaneView[]

  constructor() {
    this.views = [{ renderer: () => ({ draw: (target) => this.draw(target) }) }]
  }

  /**
   * Draw these segments instead of the last ones: a metric's alone, or one per
   * metric of the composite bars, from the edge outwards. `bars` are the chosen
   * metric's, in strike order: they give the strikes and the bar under the
   * pointer. The major levels of every segment's metric are thick.
   */
  setBars(bars: ProfileBar[], segments: BarSegments[]) {
    this.bars = bars
    this.segments = segments.map((segment) => ({
      ...segment,
      nets: new Map(segment.bars.map((bar) => [bar.strike, bar.net])),
    }))
    this.gap = strikeGap(bars)
    this.majors = segments
      .flatMap((segment) => Object.values(majorStrikes(segment.bars)))
      .filter((strike) => strike !== null)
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
      if (!this.shown || !this.bars.length) return

      const edge = bitmapSize.width
      const strip = fullStripWidth(bitmapSize.width / horizontalPixelRatio)
      const reach = Math.max(0, strip - EDGE_MARGIN) * horizontalPixelRatio
      const lengths = segmentLengths(
        this.segments.map((segment) => segment.bars),
        reach,
      )
      const thickness = this.thickness(series)
      // The major levels' bars last, so they're over any they touch
      const isMajor = (bar: ProfileBar) => this.majors.includes(bar.strike)
      const ordered = [...this.bars.filter((bar) => !isMajor(bar)), ...this.bars.filter(isMajor)]
      for (const bar of ordered) {
        const y = series.priceToCoordinate(bar.strike)
        const parts = lengths.get(bar.strike)
        if (y === null || !parts) continue
        const barThickness = (isMajor(bar) ? thickness.major : thickness.normal) * verticalPixelRatio
        const top = Math.round(y * verticalPixelRatio - barThickness / 2)
        const height = Math.round(barThickness)
        const outer = parts.findLastIndex((length) => length > 0)
        let left = edge
        parts.forEach((length, index) => {
          if (!length) return
          left -= length
          // Only the whole bar's outer, left end is rounded: the segments meet
          // square, as does the end on the edge
          const radius =
            index === outer
              ? Math.min(CORNER_RADIUS * horizontalPixelRatio, height / 2, length)
              : 0
          const { colors, nets } = this.segments[index]
          context.fillStyle = nets.get(bar.strike)! > 0 ? colors.positive : colors.negative
          context.beginPath()
          context.roundRect(left, top, length, height, [radius, 0, 0, radius])
          context.fill()
        })
        this.drawn.push({
          bar,
          left: left / horizontalPixelRatio,
          top: top / verticalPixelRatio,
          right: edge / horizontalPixelRatio,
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
