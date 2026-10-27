// The liquidity layers drawn over the chart, each on or off. The one layer
// for now is the bubbles; the liquidity map joins them later

export type Layers = {
  bubbles: boolean
}

// Where this browser keeps them
const KEY = 'trade-gamma.liquidity-layers'

const ALL_ON: Layers = { bubbles: true }

/** Whether the liquidity button shows active: any layer is on. */
export function anyLayerOn(layers: Layers): boolean {
  return Object.values(layers).some(Boolean)
}

/** What a click on the liquidity button does: all off if any is on, else all on. */
export function toggleAll(layers: Layers): Layers {
  const on = !anyLayerOn(layers)
  return { bubbles: on }
}

/** The layers this browser kept: all on if it keeps nothing (a private window) or what it kept isn't layers. */
export function loadLayers(): Layers {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Layers> | null
    if (kept && typeof kept.bubbles === 'boolean') return { bubbles: kept.bubbles }
  } catch {
    // Unreadable: start with all on
  }
  return { ...ALL_ON }
}

/** Keeps the layers in this browser, if it lets them be kept. */
export function saveLayers(layers: Layers) {
  try {
    localStorage.setItem(KEY, JSON.stringify(layers))
  } catch {
    // Not kept: the next page load starts with all on
  }
}
