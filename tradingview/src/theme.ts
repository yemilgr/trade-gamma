// The extension's two looks, light and dark, and which one a chart gets: the popup's setting, or
// with "auto" the chart's own background (a chart can have its own, apart from TradingView's theme).
// Every color the extension draws with is here.

import type { Metric } from './protocol'

export type Theme = 'light' | 'dark'
export type ThemeSetting = 'auto' | Theme

export interface Palette {
  /** The major levels' lines and labels, and the bars, by metric and sign */
  majors: Record<Metric, { positive: string; negative: string }>
  /** The bars' alpha, appended to the majors' colors */
  barAlpha: string
  expectedMove: string
  zeroGamma: string
  /** The pill's and the tooltip's */
  surface: string
  text: string
  tones: { ok: string; muted: string; warn: string; error: string }
}

export const PALETTE: Record<Theme, Palette> = {
  dark: {
    majors: { VOL: { positive: '#3fb68b', negative: '#e05561' }, OI: { positive: '#4d84f0', negative: '#f0883e' } },
    barAlpha: 'bf',
    expectedMove: '#6b7280',
    zeroGamma: '#e8eaed',
    surface: 'rgba(19, 23, 34, 0.88)',
    text: '#e8eaed',
    tones: { ok: '#3fb68b', muted: '#9aa0a6', warn: '#f0b429', error: '#e05561' },
  },
  // Darker shades: the light ones were hard to read on white
  light: {
    majors: { VOL: { positive: '#0b8a5c', negative: '#d1343f' }, OI: { positive: '#2962ff', negative: '#d9650f' } },
    barAlpha: 'cc',
    expectedMove: '#5d6470',
    zeroGamma: '#131722',
    surface: 'rgba(255, 255, 255, 0.92)',
    text: '#131722',
    tones: { ok: '#0b8a5c', muted: '#5d6470', warn: '#b7791f', error: '#d1343f' },
  },
}

/** A color's red, green and blue (0–255), from #rgb, #rrggbb, #rrggbbaa, rgb() or rgba(); null if it isn't one */
function rgbOf(css: string): [number, number, number] | null {
  const color = css.trim().toLowerCase()
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(color)?.[1]
  if (hex) {
    const full = hex.length === 3 ? [...hex].map((digit) => digit + digit).join('') : hex
    return [0, 2, 4].map((at) => parseInt(full.slice(at, at + 2), 16)) as [number, number, number]
  }
  const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(color)
  return rgb ? [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])] : null
}

/** Whether a background color is dark (relative luminance under a half); null if it can't be read */
export function isDarkColor(css: string): boolean | null {
  const rgb = rgbOf(css)
  if (!rgb) return null
  const [r, g, b] = rgb.map((channel) => {
    const c = channel / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.5
}

/** What the page tells of the chart's look, each null when it can't */
export interface ChartLook {
  /** The chart's background color */
  background: string | null
  /** TradingView's own reading of it: "light" or "dark" */
  basedTheme: string | null
  /** TradingView's theme, for the whole site */
  siteDark: boolean
}

/** The look a chart gets: the setting's, or with "auto" its background's, TradingView's reading of it, or the site's */
export function themeOf(setting: ThemeSetting, chart: ChartLook): Theme {
  if (setting !== 'auto') return setting
  const dark = chart.background === null ? null : isDarkColor(chart.background)
  if (dark !== null) return dark ? 'dark' : 'light'
  if (chart.basedTheme === 'light' || chart.basedTheme === 'dark') return chart.basedTheme
  return chart.siteDark ? 'dark' : 'light'
}
