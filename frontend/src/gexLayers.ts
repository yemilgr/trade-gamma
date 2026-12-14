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
  // The 1st expiration's and the 2nd's
  majors: [boolean, boolean]
  zeroGamma: boolean
  expectedMove: boolean
}

// The kept state's key (ADR 0013)
const KEY = 'gex-layers'

/**
 * The metrics once the menu's button of one of them is pressed. VOL and OI can
 * both be on, for composite bars: then the metric is VOL, whichever was on
 * first, so what is of one metric (the net GEX, the companion) doesn't depend
 * on the order of the presses. With both, the one pressed goes. One is always
 * on.
 */
export function pressMetric(
  metric: Metric,
  composite: boolean,
  pressed: Metric,
): { metric: Metric; composite: boolean } {
  if (composite) return { metric: pressed === 'VOL' ? 'OI' : 'VOL', composite: false }
  return pressed === metric ? { metric, composite: false } : { metric: 'VOL', composite: true }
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
    composite: kept?.composite === true,
    majors: [on(majors[0]), on(majors[1])],
    zeroGamma: on(kept?.zeroGamma),
    expectedMove: on(kept?.expectedMove),
  }
}

/** Keeps the layers. */
export function saveGexLayers(layers: GexLayers) {
  prefs.set(KEY, layers)
}
