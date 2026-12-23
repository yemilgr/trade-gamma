import type { GexLayers } from '../gexLayers.ts'
import { METRICS, type Metric, type MetricProfile, type Profile } from '../types.ts'

// A price line over the chart: an expiration's major level, the zero gamma,
// or an edge of the 1st expiration's expected move
export type Level = {
  // 'entry': a contract chart's average entry price (spec 31)
  kind: 'major' | 'zero-gamma' | 'expected-move' | 'entry'
  price: number
  // VOL+ 0DTE 765, ZG VOL · 763.04, or EM 0DTE +3.92
  label: string
  // The label without its price, which the axis shows next to it (the zero
  // gamma's: a major level's and the expected move's are in their pills)
  title: string
  // The CSS variable with its color, for the line, the pill and the legend
  color: string
  style: 'dashed' | 'dotted' | 'sparse-dotted'
}

/** Whether a line has its label in a pill at the chart's left edge. */
export function hasPill(level: Level): boolean {
  return level.kind === 'major' || level.kind === 'expected-move'
}

/**
 * Whether a line has its price on the axis. A major level's is in its
 * pill, and the average entry's isn't wanted: the fill marks show where the
 * entries were (spec 33), and the legend still says the price.
 */
export function hasAxisLabel(level: Level): boolean {
  return level.kind !== 'major' && level.kind !== 'entry'
}

// The CSS variables with each metric's colors for its major levels: OI's
// apart from VOL's
const MAJOR_COLORS: Record<Metric, { positive: string; negative: string }> = {
  VOL: { positive: '--positive', negative: '--negative' },
  OI: { positive: '--oi-positive', negative: '--oi-negative' },
}

// A value on each side, with the sign of its label and its side
function bySide<T>(positive: T, negative: T) {
  return [
    [positive, '+', 'positive'],
    [negative, '−', 'negative'],
  ] as const
}

/**
 * The lines a metric's profile draws (docs/SPEC.md §8.2): each expiration's
 * major levels, dashed for the 1st and dotted for the 2nd, then the zero
 * gamma, dotted; those of the layers on.
 */
export function profileLevels(
  metric: Metric,
  { majors, zero_gamma }: MetricProfile,
  layers: GexLayers,
): Level[] {
  const levels: Level[] = []
  majors.forEach(({ dte, positive, negative }, index) => {
    if (!(layers.majors[index] ?? true)) return
    const style = index === 0 ? 'dashed' : 'dotted'
    for (const [strike, sign, side] of bySide(positive, negative)) {
      if (strike === null) continue
      const title = `${metric}${sign} ${dte}DTE`
      const color = MAJOR_COLORS[metric][side]
      levels.push({ kind: 'major', price: strike, label: `${title} ${strike}`, title, color, style })
    }
  })
  if (zero_gamma !== null && layers.zeroGamma) {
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

/**
 * The edges of the 1st expiration's expected move around the snapshot's spot
 * (docs/SPEC.md §8.2), gray and sparsely dotted, the same with either metric;
 * none if it has no expected move.
 */
export function expectedMoveLevels({ spot, expirations }: Profile): Level[] {
  const first = expirations[0]
  if (!first || first.expected_move === null) return []
  const move = first.expected_move
  return bySide(spot + move, spot - move).map(([price, sign]) => {
    // The axis shows the price; the title, how far it is from the spot
    const title = `EM ${first.dte}DTE ${sign}${move.toFixed(2)}`
    return {
      kind: 'expected-move',
      price,
      label: title,
      title,
      color: '--expected-move',
      style: 'sparse-dotted',
    }
  })
}

/**
 * The lines of composite bars: both metrics' major levels, those of the
 * layers on, and no zero gamma. Those at a strike are one line, named after
 * each, by DTE (`VOL+ OI+ 0DTE 640`), styled as the first of them: the 1st
 * expiration's before the 2nd's, VOL before OI.
 */
export function compositeLevels(metrics: Profile['metrics'], layers: GexLayers): Level[] {
  const majors = METRICS.flatMap((metric) =>
    metrics[metric].majors.flatMap(({ dte, positive, negative }, index) =>
      (layers.majors[index] ?? true)
        ? bySide(positive, negative).flatMap(([strike, sign, side]) =>
            strike === null
              ? []
              : [{ index, dte, strike, name: `${metric}${sign}`, color: MAJOR_COLORS[metric][side] }],
          )
        : [],
    ),
  ).sort((a, b) => a.index - b.index)
  return [...new Set(majors.map((major) => major.strike))].map((strike) => {
    const here = majors.filter((major) => major.strike === strike)
    const title = [...new Set(here.map((major) => major.dte))]
      .map((dte) => `${here.filter((major) => major.dte === dte).map((major) => major.name).join(' ')} ${dte}DTE`)
      .join(' · ')
    const { index, color } = here[0]!
    const style = index === 0 ? 'dashed' : 'dotted'
    return { kind: 'major', price: strike, label: `${title} ${strike}`, title, color, style }
  })
}

/**
 * The lines a profile draws with a metric, or with composite bars those of
 * both (compositeLevels): its levels and the expected move's edges, those of
 * the layers on. With both metrics off, the expected move's alone.
 */
export function gexLevels(profile: Profile, metric: Metric, layers: GexLayers): Level[] {
  return [
    ...(layers.metricOff
      ? []
      : layers.composite
        ? compositeLevels(profile.metrics, layers)
        : profileLevels(metric, profile.metrics[metric], layers)),
    ...(layers.expectedMove ? expectedMoveLevels(profile) : []),
  ]
}
