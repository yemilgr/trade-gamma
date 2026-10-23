import type { Metric, MetricProfile } from '../types.ts'

// A price line over the chart: an expiration's major level, or the zero gamma
export type Level = {
  kind: 'major' | 'zero-gamma'
  price: number
  // VOL+ 0DTE 765, or ZG VOL · 763.04
  label: string
  // The label without its price, which the axis shows next to it
  title: string
  // The CSS variable with its color, for the line, the pill and the legend
  color: string
  style: 'dashed' | 'dotted'
}

// The CSS variables with each metric's colors for its major levels: OI's
// apart from VOL's
const MAJOR_COLORS: Record<Metric, { positive: string; negative: string }> = {
  VOL: { positive: '--positive', negative: '--negative' },
  OI: { positive: '--oi-positive', negative: '--oi-negative' },
}

/**
 * The lines a metric's profile draws (docs/SPEC.md §8.2): each expiration's
 * major levels, dashed for the 1st and dotted for the 2nd, then the zero
 * gamma, dotted.
 */
export function profileLevels(metric: Metric, { majors, zero_gamma }: MetricProfile): Level[] {
  const levels: Level[] = []
  majors.forEach(({ dte, positive, negative }, index) => {
    const style = index === 0 ? 'dashed' : 'dotted'
    const sides = [
      [positive, '+', 'positive'],
      [negative, '−', 'negative'],
    ] as const
    for (const [strike, sign, side] of sides) {
      if (strike === null) continue
      const title = `${metric}${sign} ${dte}DTE`
      const color = MAJOR_COLORS[metric][side]
      levels.push({ kind: 'major', price: strike, label: `${title} ${strike}`, title, color, style })
    }
  })
  if (zero_gamma !== null) {
    const title = `ZG ${metric} ·`
    levels.push({
      kind: 'zero-gamma',
      price: zero_gamma,
      label: `${title} ${zero_gamma.toFixed(2)}`,
      title,
      color: '--zero-gamma',
      style: 'dotted',
    })
  }
  return levels
}
