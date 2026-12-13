// The level lines on the chart, as the app (frontend/src/chart/levels.ts) and wrun's indicator draw
// them: each of the first two expirations' major levels, dashed for the 1st and dotted for the next,
// the zero gamma and the edges of the 1st expiration's expected move, dotted. Each line has its text at
// the chart's left and its price on the scale.

import type { Metric, Profile } from './protocol'
import { DEFAULT_SETTINGS, type Settings } from './settings'

/** Which lines are drawn */
export type Shown = Pick<Settings, 'firstMajors' | 'nextMajors' | 'zeroGamma' | 'expectedMove'>

export type LineStyle = 'solid' | 'dotted' | 'dashed'

export interface Level {
  /** Which line it is, the same from one profile to the next, so the line is moved, not drawn anew */
  key: string
  price: number
  text: string
  color: string
  style: LineStyle
}

const MAJOR_COLORS: Record<Metric, { positive: string; negative: string }> = {
  VOL: { positive: '#3fb68b', negative: '#e05561' },
  OI: { positive: '#4d84f0', negative: '#f0883e' },
}
const EXPECTED_MOVE_COLOR = '#6b7280'

/** The zero gamma's color: light on a dark chart, dark on a light one */
export function zeroGammaColor(dark: boolean): string {
  return dark ? '#e8eaed' : '#131722'
}

function strike(price: number): string {
  return Number.isInteger(price) ? String(price) : price.toFixed(2)
}

/**
 * The lines of profile's metric that are shown, in the order they're drawn, so that where two labels
 * meet the major levels' are on top: the expected move, the zero gamma, the next expiration's majors,
 * the 1st's. A major of the next expiration at the same strike and sign as the 1st's is one line of
 * both, when both are shown.
 */
export function levelsOf(profile: Profile, metric: Metric, dark: boolean, shown: Shown = DEFAULT_SETTINGS): Level[] {
  const levels: Level[] = []
  const first = profile.expirations[0]
  if (shown.expectedMove && first && first.expected_move !== null) {
    const move = first.expected_move
    for (const [sign, side] of [['+', 1], ['−', -1]] as const) {
      levels.push({
        key: `em${sign}`,
        price: profile.spot + side * move,
        text: `EM ${first.dte}DTE ${sign}${move.toFixed(2)}`,
        color: EXPECTED_MOVE_COLOR,
        style: 'dotted',
      })
    }
  }
  const { majors, zero_gamma } = profile.metrics[metric]
  if (shown.zeroGamma && zero_gamma !== null) {
    levels.push({
      key: 'zg',
      price: zero_gamma,
      text: `ZG ${metric} · ${zero_gamma.toFixed(2)}`,
      color: zeroGammaColor(dark),
      style: 'dotted',
    })
  }
  const [firstMajors, nextMajors] = majors
  for (const side of ['positive', 'negative'] as const) {
    const sign = side === 'positive' ? '+' : '−'
    const now = shown.firstMajors ? (firstMajors?.[side] ?? null) : null
    const next = shown.nextMajors ? (nextMajors?.[side] ?? null) : null
    const color = MAJOR_COLORS[metric][side]
    if (next !== null && next !== now) {
      levels.push({ key: `next${sign}`, price: next, text: `${metric}${sign} ${nextMajors.dte}DTE ${strike(next)}`, color, style: 'dotted' })
    }
    if (now !== null) {
      const dtes = next === now ? `${firstMajors.dte}DTE·${nextMajors.dte}DTE` : `${firstMajors.dte}DTE`
      levels.push({ key: `first${sign}`, price: now, text: `${metric}${sign} ${dtes} ${strike(now)}`, color, style: 'dashed' })
    }
  }
  // The 1st expiration's majors last: on top
  return [...levels.filter((level) => !level.key.startsWith('first')), ...levels.filter((level) => level.key.startsWith('first'))]
}
