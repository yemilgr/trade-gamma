// What the extension draws: the profile's metric, which of its parts are shown, in which look and on
// which charts.
// Kept in chrome.storage.local, shared by every TradingView tab and the popup; the popup sets all of
// it and the pill's chip switches the metric.

import { type Visibility, visibilityOf } from './intervals'
import type { Metric } from './protocol'
import type { ThemeSetting } from './theme'

export interface Settings {
  /** The metric the lines, the thick bars and the rest are of; VOL when composite */
  metric: Metric
  /** VOL and OI both on: each bar has a segment of each, and both metrics' majors are drawn */
  composite: boolean
  bars: boolean
  /** The 1st expiration's major levels */
  firstMajors: boolean
  /** The next expiration's major levels */
  nextMajors: boolean
  zeroGamma: boolean
  expectedMove: boolean
  /** Light or dark, or auto: from the chart's background */
  theme: ThemeSetting
  /** On which chart intervals anything is shown at all */
  intervals: Visibility
  /** Every chart of a layout, or the active one alone */
  charts: 'all' | 'active'
}

/** Where chrome.storage.local keeps them */
export const SETTINGS_KEY = 'settings'

/** VOL, everything shown on every interval, the look from the chart's background */
export const DEFAULT_SETTINGS: Settings = {
  metric: 'VOL',
  composite: false,
  bars: true,
  firstMajors: true,
  nextMajors: true,
  zeroGamma: true,
  expectedMove: true,
  theme: 'auto',
  intervals: visibilityOf(undefined),
  charts: 'all',
}

const SWITCHES = ['bars', 'firstMajors', 'nextMajors', 'zeroGamma', 'expectedMove'] as const

/** The settings in what was stored, each field missing or not of its kind taken from the defaults */
export function settingsOf(stored: unknown): Settings {
  const value = (typeof stored === 'object' && stored !== null ? stored : {}) as Record<string, unknown>
  const settings: Settings = { ...DEFAULT_SETTINGS, intervals: visibilityOf(value.intervals) }
  if (value.metric === 'VOL' || value.metric === 'OI') settings.metric = value.metric
  if (value.theme === 'auto' || value.theme === 'light' || value.theme === 'dark') settings.theme = value.theme
  if (value.charts === 'all' || value.charts === 'active') settings.charts = value.charts
  if (typeof value.composite === 'boolean') settings.composite = value.composite
  if (settings.composite) settings.metric = 'VOL'
  for (const key of SWITCHES) {
    if (typeof value[key] === 'boolean') settings[key] = value[key]
  }
  return settings
}

type Metrics = Pick<Settings, 'metric' | 'composite'>

/**
 * The metrics once the popup's button of one of them is pressed, as the app's gex menu: VOL and OI
 * can both be on, for composite bars, and the metric is then VOL, whichever was on first; with both,
 * the one pressed goes. One is always on.
 */
export function pressMetric({ metric, composite }: Metrics, pressed: Metric): Metrics {
  if (composite) return { metric: pressed === 'VOL' ? 'OI' : 'VOL', composite: false }
  return pressed === metric ? { metric, composite: false } : { metric: 'VOL', composite: true }
}

/** What the pill's chip switches to: VOL, OI, both, and VOL again */
export function nextMetrics({ metric, composite }: Metrics): Metrics {
  if (composite) return { metric: 'VOL', composite: false }
  return metric === 'VOL' ? { metric: 'OI', composite: false } : { metric: 'VOL', composite: true }
}

/** "VOL", "OI" or "VOL+OI" */
export function metricsLabel({ metric, composite }: Metrics): string {
  return composite ? 'VOL+OI' : metric
}
