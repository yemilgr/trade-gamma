// The level lines on the chart, as the app (frontend/src/chart/levels.ts) and wrun's indicator draw
// them: each of the first two expirations' major levels, dashed for the 1st and dotted for the next,
// the zero gamma and the edges of the 1st expiration's expected move, dotted. With composite bars, both
// metrics' majors and no zero gamma. Each line has its text at
// the chart's left and its price on the scale. The colors are the theme's (theme.ts).

import type { Metric, Profile } from './protocol'
import { DEFAULT_SETTINGS, type Settings } from './settings'
import { PALETTE, type Theme } from './theme'

/** Which lines are drawn */
export type Shown = Pick<Settings, 'composite' | 'firstMajors' | 'nextMajors' | 'zeroGamma' | 'expectedMove'>

export type LineStyle = 'solid' | 'dotted' | 'dashed'

export interface Level {
  /** Which line it is, the same from one profile to the next, so the line is moved, not drawn anew */
  key: string
  price: number
  text: string
  color: string
  style: LineStyle
}

function strike(price: number): string {
  return Number.isInteger(price) ? String(price) : price.toFixed(2)
}

/**
 * Both metrics' majors that are shown, the lines at a strike being one, named after each, by DTE
 * (`VOL+ OI+ 0DTE 640`), styled as the first of them: the 1st expiration's before the next's, VOL
 * before OI. The 1st expiration's come last: on top.
 */
function compositeMajors(profile: Profile, theme: Theme, shown: Shown): Level[] {
  const palette = PALETTE[theme]
  const metrics: Metric[] = ['VOL', 'OI']
  const majors = [shown.firstMajors, shown.nextMajors].flatMap((on, index) =>
    metrics.flatMap((metric) => {
      const of = profile.metrics[metric].majors[index]
      if (!on || !of) return []
      return (['positive', 'negative'] as const).flatMap((side) => {
        const price = of[side]
        if (price === null) return []
        const sign = side === 'positive' ? '+' : '−'
        return [{ index, dte: of.dte, price, metric, sign, color: palette.majors[metric][side] }]
      })
    }),
  )
  const levels = [...new Set(majors.map((major) => major.price))].map((price): Level => {
    const here = majors.filter((major) => major.price === price)
    const names = [...new Set(here.map((major) => major.dte))].map(
      (dte) => `${here.filter((major) => major.dte === dte).map((major) => major.metric + major.sign).join(' ')} ${dte}DTE`,
    )
    const { index, metric, sign, color } = here[0]!
    return {
      key: `${index === 0 ? 'first' : 'next'}${metric}${sign}`,
      price,
      text: `${names.join(' · ')} ${strike(price)}`,
      color,
      style: index === 0 ? 'dashed' : 'dotted',
    }
  })
  return levels.reverse()
}

/**
 * The lines of profile's metric that are shown (composite, of both metrics' majors), in the order they're drawn, so that where two labels
 * meet the major levels' are on top: the expected move, the zero gamma, the next expiration's majors,
 * the 1st's. A major of the next expiration at the same strike and sign as the 1st's is one line of
 * both, when both are shown.
 */
export function levelsOf(profile: Profile, metric: Metric, theme: Theme, shown: Shown = DEFAULT_SETTINGS): Level[] {
  const palette = PALETTE[theme]
  const levels: Level[] = []
  const first = profile.expirations[0]
  if (shown.expectedMove && first && first.expected_move !== null) {
    const move = first.expected_move
    for (const [sign, side] of [['+', 1], ['−', -1]] as const) {
      levels.push({
        key: `em${sign}`,
        price: profile.spot + side * move,
        text: `EM ${first.dte}DTE ${sign}${move.toFixed(2)}`,
        color: palette.expectedMove,
        style: 'dotted',
      })
    }
  }
  if (shown.composite) return [...levels, ...compositeMajors(profile, theme, shown)]
  const { majors, zero_gamma } = profile.metrics[metric]
  if (shown.zeroGamma && zero_gamma !== null) {
    levels.push({
      key: 'zg',
      price: zero_gamma,
      text: `ZG ${metric} · ${zero_gamma.toFixed(2)}`,
      color: palette.zeroGamma,
      style: 'dotted',
    })
  }
  const [firstMajors, nextMajors] = majors
  for (const side of ['positive', 'negative'] as const) {
    const sign = side === 'positive' ? '+' : '−'
    const now = shown.firstMajors ? (firstMajors?.[side] ?? null) : null
    const next = shown.nextMajors ? (nextMajors?.[side] ?? null) : null
    const color = palette.majors[metric][side]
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
