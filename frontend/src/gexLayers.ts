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

// Where this browser keeps them
const KEY = 'trade-gamma.gex-layers'

/**
 * The layers this browser kept: all on if it keeps nothing (a private window)
 * or what it kept isn't layers. A layer it kept no value for is on.
 */
export function loadGexLayers(): GexLayers {
  let kept: Record<string, unknown> | null = null
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    if (parsed && typeof parsed === 'object') kept = parsed as Record<string, unknown>
  } catch {
    // Unreadable: start with all on
  }
  const on = (value: unknown) => (typeof value === 'boolean' ? value : true)
  const majors = Array.isArray(kept?.majors) ? kept.majors : []
  return {
    bars: on(kept?.bars),
    majors: [on(majors[0]), on(majors[1])],
    zeroGamma: on(kept?.zeroGamma),
    expectedMove: on(kept?.expectedMove),
  }
}

/** Keeps the layers in this browser, if it lets them be kept. */
export function saveGexLayers(layers: GexLayers) {
  try {
    localStorage.setItem(KEY, JSON.stringify(layers))
  } catch {
    // Not kept: the next page load starts with all on
  }
}
