// The GEX bars on the chart, as wrun's indicator and the app draw them: each strike's net GEX of the
// first expiration, a horizontal bar docked to the right of the pane at the strike's height, as long
// as its share of the largest; the two majors thicker. Green and red for VOL, blue and orange for OI,
// in the theme's shades (theme.ts). A composite bar has a segment of each metric, VOL on the pane's
// edge, each on its metric's own scale, as the app's (spec 60).

import type { Bar, Metric, Profile } from './protocol'
import { PALETTE, type Theme } from './theme'

/** The share of the pane's width the largest bar takes */
export const WIDTH_SHARE = 0.25
export const THICKNESS = 4
export const MAJOR_THICKNESS = 7

/** A bar as the pane draws it, in pixels from its top right corner */
export interface BarRect {
  strike: number
  /** The bar's middle, from the pane's top */
  y: number
  /** The whole bar's */
  width: number
  thickness: number
  /** From the pane's edge outwards */
  segments: { width: number; color: string }[]
  tooltip: string
}

/** "1.23B", "−45.6M", "812.0K" */
export function money(value: number): string {
  const size = Math.abs(value)
  const sign = value < 0 ? '−' : ''
  if (size >= 1e9) return `${sign}${(size / 1e9).toFixed(2)}B`
  if (size >= 1e6) return `${sign}${(size / 1e6).toFixed(1)}M`
  return `${sign}${(size / 1e3).toFixed(1)}K`
}

function strike(price: number): string {
  return Number.isInteger(price) ? String(price) : price.toFixed(2)
}

/**
 * The length of each segment of each strike's bar, one per metric given, from the pane's edge
 * outwards. A segment is its net's share of its metric's largest one, so each metric has a scale of
 * its own, and the longest bar is the reach long. A segment with a net is at least 1 long; a strike
 * with none in any metric has no bar.
 */
export function segmentLengths(metrics: Bar[][], reach: number): Map<number, number[]> {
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
  for (const [strikePrice, share] of shares) {
    // Each segment ends where the shares so far do, so the rounding doesn't add up
    let sum = 0
    let end = 0
    lengths.set(
      strikePrice,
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

function amounts(bar: Bar | undefined): string {
  return `Net ${money(bar?.net ?? 0)} · C ${money(bar?.call ?? 0)} / P ${money(bar?.put ?? 0)}`
}

/**
 * The bars in a pane width wide and height high, where y(price) is a price's height from the pane's
 * top (null if the scale can't tell); those off the pane are left out. Of metric alone, or
 * composite, of VOL and OI: then metric still gives the strikes, and both metrics' majors are thick.
 */
export function barRects(
  profile: Profile,
  metric: Metric,
  y: (price: number) => number | null,
  width: number,
  height: number,
  theme: Theme = 'dark',
  composite = false,
): BarRect[] {
  const { majors: colors, barAlpha } = PALETTE[theme]
  const { bars } = profile.metrics[metric]
  const shown: Metric[] = composite ? ['VOL', 'OI'] : [metric]
  const nets = shown.map((each) => new Map(profile.metrics[each].bars.map((bar) => [bar.strike, bar])))
  const lengths = segmentLengths(
    shown.map((each) => profile.metrics[each].bars),
    width * WIDTH_SHARE,
  )
  const thick = new Set(
    shown.flatMap((each) => {
      const first = profile.metrics[each].majors[0]
      return [first?.positive, first?.negative]
    }),
  )
  const rects: BarRect[] = []
  for (const bar of bars) {
    const parts = lengths.get(bar.strike)
    if (!parts) continue
    const at = y(bar.strike)
    if (at === null || !Number.isFinite(at) || at < 0 || at > height) continue
    const major = thick.has(bar.strike)
    // Both signs grow the same way: the color is the sign
    const segments = parts.flatMap((length, index) => {
      if (!length) return []
      const each = shown[index]
      const color = (nets[index].get(bar.strike)!.net > 0 ? colors[each].positive : colors[each].negative) + barAlpha
      return [{ width: length, color }]
    })
    rects.push({
      strike: bar.strike,
      y: at,
      width: segments.reduce((sum, segment) => sum + segment.width, 0),
      thickness: major ? MAJOR_THICKNESS : THICKNESS,
      segments,
      tooltip: composite
        ? [strike(bar.strike), ...shown.map((each, index) => `${each} · ${amounts(nets[index].get(bar.strike))}`)].join('\n')
        : `${strike(bar.strike)} · ${amounts(bar)}`,
    })
  }
  return rects
}

/**
 * What sets where profile's bars are in a pane width wide and height high: the heights y() gives the
 * lowest and highest strike, and the pane's size; null with no bars or no height for them. A price's
 * height is affine in it (or in its log) on every scale, so two strikes pin every other one down: the
 * key changes whenever a bar would move. It's read off y() itself, not the visible range, because
 * TradingView doesn't always update the range and y() in the same frame.
 */
export function placementKey(
  profile: Profile,
  metric: Metric,
  y: (price: number) => number | null,
  width: number,
  height: number,
): string | null {
  const strikes = profile.metrics[metric].bars.map((bar) => bar.strike)
  if (!strikes.length) return null
  const low = y(Math.min(...strikes))
  const high = y(Math.max(...strikes))
  if (low === null || high === null || !Number.isFinite(low) || !Number.isFinite(high)) return null
  return `${low}:${high}:${width}x${height}`
}

/** The bar under a point of the pane (x from its left), if any: the nearest of those it touches */
export function barAt(rects: BarRect[], x: number, yAt: number, width: number): BarRect | null {
  let best: BarRect | null = null
  for (const rect of rects) {
    const reach = rect.thickness / 2 + 2
    if (Math.abs(yAt - rect.y) > reach || x < width - rect.width - 2) continue
    if (!best || Math.abs(yAt - rect.y) < Math.abs(yAt - best.y)) best = rect
  }
  return best
}
