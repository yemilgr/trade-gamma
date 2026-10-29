// Which indicators are drawn over the candles, each on or off

import { INDICATORS, type IndicatorId } from './indicators.ts'

export type IndicatorLayers = Record<IndicatorId, boolean>

// Where this browser keeps them
const KEY = 'trade-gamma.indicators'

/**
 * The indicators this browser kept on. Any it keeps no valid value for (all
 * of them in a private window, or at first) is off.
 */
export function loadIndicatorLayers(): IndicatorLayers {
  let kept: Record<string, unknown> | null = null
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    if (parsed && typeof parsed === 'object') kept = parsed as Record<string, unknown>
  } catch {
    // Unreadable: start with all off
  }
  return Object.fromEntries(
    INDICATORS.map(({ id }) => [id, kept?.[id] === true]),
  ) as IndicatorLayers
}

/** Keeps them in this browser, if it lets them be kept. */
export function saveIndicatorLayers(layers: IndicatorLayers) {
  try {
    localStorage.setItem(KEY, JSON.stringify(layers))
  } catch {
    // Not kept: the next page load starts with all off
  }
}
