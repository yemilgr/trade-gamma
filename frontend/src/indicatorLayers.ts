// Which indicators are drawn over the candles, each on or off

import { perIndicator, type PerIndicator } from './indicators.ts'

export type IndicatorLayers = PerIndicator<boolean>

// Where this browser keeps them
const KEY = 'trade-gamma.indicators'

/**
 * The indicators this browser kept on. Any it keeps no valid value for (all
 * of them in a private window, or at first) is off.
 */
export function loadIndicatorLayers(): IndicatorLayers {
  let parsed: unknown = null
  try {
    parsed = JSON.parse(localStorage.getItem(KEY) ?? 'null')
  } catch {
    // Unreadable: start with all off
  }
  return indicatorLayersOf(parsed)
}

/** Value read as the indicators on, as loadIndicatorLayers reads what's kept. */
export function indicatorLayersOf(value: unknown): IndicatorLayers {
  const kept = value && typeof value === 'object' ? (value as Record<string, unknown>) : null
  return perIndicator(({ id }) => kept?.[id] === true)
}

/** Keeps them in this browser, if it lets them be kept. */
export function saveIndicatorLayers(layers: IndicatorLayers) {
  try {
    localStorage.setItem(KEY, JSON.stringify(layers))
  } catch {
    // Not kept: the next page load starts with all off
  }
}
