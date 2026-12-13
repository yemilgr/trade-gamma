// What the extension draws: the profile's metric and which of its parts are shown. Kept in
// chrome.storage.local, shared by every TradingView tab and the popup; the popup sets all of it and
// the pill's chip switches the metric.

import type { Metric } from './protocol'

export interface Settings {
  metric: Metric
  bars: boolean
  /** The 1st expiration's major levels */
  firstMajors: boolean
  /** The next expiration's major levels */
  nextMajors: boolean
  zeroGamma: boolean
  expectedMove: boolean
}

/** Where chrome.storage.local keeps them */
export const SETTINGS_KEY = 'settings'

/** VOL, everything shown */
export const DEFAULT_SETTINGS: Settings = {
  metric: 'VOL',
  bars: true,
  firstMajors: true,
  nextMajors: true,
  zeroGamma: true,
  expectedMove: true,
}

const SWITCHES = ['bars', 'firstMajors', 'nextMajors', 'zeroGamma', 'expectedMove'] as const

/** The settings in what was stored, each field missing or not of its kind taken from the defaults */
export function settingsOf(stored: unknown): Settings {
  const value = (typeof stored === 'object' && stored !== null ? stored : {}) as Record<string, unknown>
  const settings: Settings = { ...DEFAULT_SETTINGS }
  if (value.metric === 'VOL' || value.metric === 'OI') settings.metric = value.metric
  for (const key of SWITCHES) {
    if (typeof value[key] === 'boolean') settings[key] = value[key]
  }
  return settings
}

/** The other metric: what the pill's chip switches to */
export function otherMetric(metric: Metric): Metric {
  return metric === 'VOL' ? 'OI' : 'VOL'
}
