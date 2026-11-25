// The chart's candle and background colors a theme's user has overridden, kept
// per theme (the kept state, ADR 0013). What isn't overridden is the theme's
// own template, the CSS tokens in index.css; reset removes the override.

import { prefs } from './prefs.ts'
import { THEMES, type ThemeId } from './theme.ts'

// The kept state's key
const KEY = 'chart-colors'

export const CHART_COLOR_FIELDS = [
  'bg',
  'upBody',
  'upBorder',
  'upWick',
  'downBody',
  'downBorder',
  'downWick',
] as const
export type ChartColorField = (typeof CHART_COLOR_FIELDS)[number]

// The CSS token holding each field's template color
export const FIELD_TOKENS: Record<ChartColorField, string> = {
  bg: '--bg',
  upBody: '--candle-up-body',
  upBorder: '--candle-up-border',
  upWick: '--candle-up-wick',
  downBody: '--candle-down-body',
  downBorder: '--candle-down-border',
  downWick: '--candle-down-wick',
}

export type ChartColors = Record<ChartColorField, string>
export type ThemeColors = Partial<ChartColors>
export type ChartColorOverrides = Partial<Record<ThemeId, ThemeColors>>

const HEX = /^#[0-9a-f]{6}$/i

/** The overrides in what was kept, dropping what isn't one (it may be from another version). */
export function readChartColors(kept: unknown): ChartColorOverrides {
  const overrides: ChartColorOverrides = {}
  if (typeof kept !== 'object' || kept === null) return overrides
  for (const { id } of THEMES) {
    const raw = (kept as Record<string, unknown>)[id]
    if (typeof raw !== 'object' || raw === null) continue
    const colors: ThemeColors = {}
    for (const field of CHART_COLOR_FIELDS) {
      const value = (raw as Record<string, unknown>)[field]
      if (typeof value === 'string' && HEX.test(value)) colors[field] = value.toLowerCase()
    }
    if (Object.keys(colors).length > 0) overrides[id] = colors
  }
  return overrides
}

/** The colors of a theme: its overrides over its template (`template` reads a token's color). */
export function resolveChartColors(
  theme: ThemeId,
  overrides: ChartColorOverrides,
  template: (token: string) => string,
): ChartColors {
  const own = overrides[theme] ?? {}
  const colors = {} as ChartColors
  for (const field of CHART_COLOR_FIELDS) colors[field] = own[field] ?? template(FIELD_TOKENS[field])
  return colors
}

/** The overrides with a theme's replaced by `colors`, none left if it has none. */
export function withThemeColors(
  overrides: ChartColorOverrides,
  theme: ThemeId,
  colors: ThemeColors,
): ChartColorOverrides {
  const next = { ...overrides }
  if (Object.keys(colors).length > 0) next[theme] = colors
  else delete next[theme]
  return next
}

/** The overrides kept now. */
export function loadChartColors(): ChartColorOverrides {
  return readChartColors(prefs.get(KEY))
}

/** Keeps the overrides, or forgets them all if there are none. */
export function saveChartColors(overrides: ChartColorOverrides) {
  if (Object.keys(overrides).length === 0) prefs.remove(KEY)
  else prefs.set(KEY, overrides)
}

/** A typed or pasted hex color (3 or 6 digits, `#` optional) as `#rrggbb`; null if it isn't one. */
export function parseHex(text: string): string | null {
  const digits = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text.trim())?.[1]
  if (!digits) return null
  const full = digits.length === 3 ? [...digits].map((d) => d + d).join('') : digits
  return `#${full.toLowerCase()}`
}

/** A CSS color as `#rrggbb` for a color input (alpha dropped); black if it isn't one. */
export function toHex(color: string): string {
  const c = color.trim()
  if (HEX.test(c)) return c.toLowerCase()
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(c)
  if (short) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`.toLowerCase()
  const rgb = /^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i.exec(c)
  if (rgb) {
    return '#' + [rgb[1], rgb[2], rgb[3]].map((n) => Math.min(255, Number(n)).toString(16).padStart(2, '0')).join('')
  }
  return '#000000'
}
