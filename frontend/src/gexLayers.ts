import { prefs } from './prefs.ts'
import type { Metric } from './types.ts'

// What the GEX profile draws over the chart, each on or off: its bars (and
// whether they're composite), each expiration's major levels, the zero gamma
// (with its zones) and the 1st expiration's expected move

export type GexLayers = {
  bars: boolean
  // Both metrics are chosen: the bars show VOL and OI at once, a segment each.
  // Off unless turned on
  composite: boolean
  // Neither metric is chosen: nothing of one is drawn, nor alerted of. The
  // chart's metric keeps the last one, for what needs one. Never with composite
  metricOff: boolean
  // The 1st expiration's and the 2nd's
  majors: [boolean, boolean]
  zeroGamma: boolean
  expectedMove: boolean
}

// The kept state's key (ADR 0013)
const KEY = 'gex-layers'

// Which metrics the menu's buttons have on: metric's, both (composite) or
// neither (off)
export type MetricChoice = { metric: Metric; composite: boolean; off: boolean }

/**
 * The choice once the menu's button of a metric is pressed, which turns it on
 * or off. VOL and OI can both be on, for composite bars: then the metric is
 * VOL, whichever was on first, so what is of one metric (the net GEX, the
 * companion) doesn't depend on the order of the presses. Both can be off.
 */
export function pressMetric({ metric, composite, off }: MetricChoice, pressed: Metric): MetricChoice {
  if (off) return { metric: pressed, composite: false, off: false }
  if (composite) return { metric: pressed === 'VOL' ? 'OI' : 'VOL', composite: false, off: false }
  return pressed === metric
    ? { metric, composite: false, off: true }
    : { metric: 'VOL', composite: true, off: false }
}

/**
 * The layers kept: as at first (all on but the composite bars) if it keeps
 * nothing (a private window) or what it kept isn't layers. A layer it kept no
 * value for is as at first.
 */
export function loadGexLayers(): GexLayers {
  return gexLayersOf(prefs.get(KEY))
}

/** Value read as GEX layers, as loadGexLayers reads what's kept. */
export function gexLayersOf(value: unknown): GexLayers {
  const kept = value && typeof value === 'object' ? (value as Record<string, unknown>) : null
  const on = (value: unknown) => (typeof value === 'boolean' ? value : true)
  const majors = Array.isArray(kept?.majors) ? kept.majors : []
  return {
    bars: on(kept?.bars),
    composite: kept?.composite === true && kept.metricOff !== true,
    metricOff: kept?.metricOff === true,
    majors: [on(majors[0]), on(majors[1])],
    zeroGamma: on(kept?.zeroGamma),
    expectedMove: on(kept?.expectedMove),
  }
}

/** Keeps the layers. */
export function saveGexLayers(layers: GexLayers) {
  prefs.set(KEY, layers)
}
