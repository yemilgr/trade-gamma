// Which indicators are drawn over the candles, each on or off

import { perIndicator, type PerIndicator } from './indicators.ts'
import { prefs } from './prefs.ts'

export type IndicatorLayers = PerIndicator<boolean>

// Where this browser keeps them
// The kept state's key (ADR 0013)
const KEY = 'indicators'

/**
 * The indicators this browser kept on. Any it keeps no valid value for (all
 * of them in a private window, or at first) is off.
 */
export function loadIndicatorLayers(): IndicatorLayers {
  return indicatorLayersOf(prefs.get(KEY))
}

/** Value read as the indicators on, as loadIndicatorLayers reads what's kept. */
export function indicatorLayersOf(value: unknown): IndicatorLayers {
  const kept = value && typeof value === 'object' ? (value as Record<string, unknown>) : null
  return perIndicator(({ id }) => kept?.[id] === true)
}

/** Keeps them in this browser, if it lets them be kept. */
export function saveIndicatorLayers(layers: IndicatorLayers) {
  prefs.set(KEY, layers)
}
