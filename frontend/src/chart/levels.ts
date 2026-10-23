import type { Metric, MetricProfile } from '../types.ts'

// A price line over the chart: an expiration's major level, or the zero gamma
export type Level = {
  kind: 'major' | 'zero-gamma'
  price: number
  // VOL+ 0DTE 765, or ZG VOL · 763.04
  label: string
  // The label without its price, which the axis shows next to it
  title: string
  tone: 'positive' | 'negative' | 'neutral'
  style: 'dashed' | 'dotted'
}

// The CSS variable with each tone's color, for the lines and the legend
export const TONE_COLORS: Record<Level['tone'], string> = {
  positive: '--positive',
  negative: '--negative',
  neutral: '--zero-gamma',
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
    for (const [strike, sign, tone] of sides) {
      if (strike === null) continue
      const title = `${metric}${sign} ${dte}DTE`
      levels.push({ kind: 'major', price: strike, label: `${title} ${strike}`, title, tone, style })
    }
  })
  if (zero_gamma !== null) {
    const title = `ZG ${metric} ·`
    levels.push({
      kind: 'zero-gamma',
      price: zero_gamma,
      label: `${title} ${zero_gamma.toFixed(2)}`,
      title,
      tone: 'neutral',
      style: 'dotted',
    })
  }
  return levels
}
