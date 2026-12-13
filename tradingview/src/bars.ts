// The GEX bars on the chart, as wrun's indicator and the app draw them: each strike's net GEX of the
// first expiration, a horizontal bar docked to the right of the pane at the strike's height, as long
// as its share of the largest; the two majors thicker. Green and red for VOL, blue and orange for OI,
// in the theme's shades (theme.ts).

import type { Metric, Profile } from './protocol'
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
  width: number
  thickness: number
  color: string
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
 * The bars of profile's metric in a pane width wide and height high, where y(price) is a price's
 * height from the pane's top (null if the scale can't tell); those off the pane are left out.
 */
export function barRects(
  profile: Profile,
  metric: Metric,
  y: (price: number) => number | null,
  width: number,
  height: number,
  theme: Theme = 'dark',
): BarRect[] {
  const { majors: colors, barAlpha } = PALETTE[theme]
  const { bars, majors } = profile.metrics[metric]
  const largest = Math.max(0, ...bars.map((bar) => Math.abs(bar.net)))
  if (largest === 0) return []
  const first = majors[0]
  const rects: BarRect[] = []
  for (const bar of bars) {
    if (bar.net === 0) continue
    const at = y(bar.strike)
    if (at === null || !Number.isFinite(at) || at < 0 || at > height) continue
    const major = bar.strike === first?.positive || bar.strike === first?.negative
    rects.push({
      strike: bar.strike,
      y: at,
      // Both signs grow the same way: the color is the sign
      width: Math.max(1, (Math.abs(bar.net) / largest) * width * WIDTH_SHARE),
      thickness: major ? MAJOR_THICKNESS : THICKNESS,
      color: (bar.net > 0 ? colors[metric].positive : colors[metric].negative) + barAlpha,
      tooltip: `${strike(bar.strike)} · Net ${money(bar.net)} · C ${money(bar.call)} / P ${money(bar.put)}`,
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
