import { prefs } from './prefs.ts'

// What the GEX profile draws over the chart, each on or off: its bars, each
// expiration's major levels, the zero gamma (with its zones) and the 1st
// expiration's expected move

export type GexLayers = {
  bars: boolean
  // The 1st expiration's and the 2nd's
  majors: [boolean, boolean]
  zeroGamma: boolean
  expectedMove: boolean
}

// The kept state's key (ADR 0013)
// The kept state's key (ADR 0013)
const KEY = 'gex-layers'

/**
 * The layers kept: all on if it keeps nothing (a private window)
 * or what it kept isn't layers. A layer it kept no value for is on.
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
    majors: [on(majors[0]), on(majors[1])],
    zeroGamma: on(kept?.zeroGamma),
    expectedMove: on(kept?.expectedMove),
  }
}

/** Keeps the layers. */
export function saveGexLayers(layers: GexLayers) {
  prefs.set(KEY, layers)
}
