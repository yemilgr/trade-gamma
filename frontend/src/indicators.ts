// The indicators drawn over the candles, worked out from the candles of the
// interval shown (the one in progress too), as TradingView does

import type { IndicatorLayers } from './indicatorLayers.ts'
import type { Interval } from './interval.ts'
import { sessionStarts } from './time.ts'
import type { Candle } from './types.ts'

// A value of an indicator at a candle's time, in Unix seconds
export type Point = { time: number; value: number }

// A stretch of an indicator drawn as one line; nothing is drawn between two
export type Segment = Point[]

export type IndicatorId = 'vwap' | 'sma20' | 'sma50' | 'sma200'

// Why an indicator draws nothing over candles that are there, said beside
// its switch, and whether that switch is then disabled
export type Notice = { text: string; disables: boolean }

export type Indicator = {
  id: IndicatorId
  // Beside its switch in the dropdown
  name: string
  // On the price axis and in the dropdown's summary
  title: string
  // The CSS variable with its line's color
  color: string
  // Its stretches over these candles, in time order
  segments: (candles: readonly Candle[]) => Segment[]
  // Why it has none over candles that are there, at this interval
  notice: (interval: Interval) => Notice
}

function movingAverage(period: 20 | 50 | 200): Indicator {
  return {
    id: `sma${period}`,
    name: `SMA ${period}`,
    title: String(period),
    color: `--indicator-sma${period}`,
    segments: (candles) => sma(candles, period),
    // Fewer candles than its period
    notice: (interval) => ({ text: `pocas velas a ${interval}`, disables: false }),
  }
}

// The session's, from each one's first candle; none for an index, whose candles have no volume
const SESSION_VWAP: Indicator = {
  id: 'vwap',
  name: 'VWAP',
  title: 'VWAP',
  color: '--indicator-vwap',
  segments: vwap,
  notice: () => ({ text: 'sin volumen', disables: true }),
}

// In the dropdown's order, and its summary's
export const INDICATORS: readonly Indicator[] = [
  SESSION_VWAP,
  movingAverage(20),
  movingAverage(50),
  movingAverage(200),
]

// Something of each indicator
export type PerIndicator<T> = Record<IndicatorId, T>

/** That something of each indicator, in INDICATORS' order. */
export function perIndicator<T>(value: (indicator: Indicator) => T): PerIndicator<T> {
  return Object.fromEntries(
    INDICATORS.map((indicator) => [indicator.id, value(indicator)]),
  ) as PerIndicator<T>
}

// What an indicator draws over the candles, and why nothing if it draws
// nothing over candles that are there
export type IndicatorLine = { segments: Segment[]; notice: Notice | null }

/**
 * What each indicator draws over these candles (those on the chart, the
 * live ones too) at this interval: with no candles, while a ticker loads,
 * nothing and no notice.
 */
export function indicatorLines(
  candles: readonly Candle[],
  interval: Interval,
): PerIndicator<IndicatorLine> {
  return perIndicator((indicator) => {
    const segments = indicator.segments(candles)
    const drawsNothing = candles.length > 0 && segments.length === 0
    return { segments, notice: drawsNothing ? indicator.notice(interval) : null }
  })
}

// What the dropdown knows of an indicator over the candles on the chart
export type IndicatorStatus = { drawable: boolean; notice: Notice | null }
export type IndicatorStatuses = PerIndicator<IndicatorStatus>

// With no candles on the chart: nothing to draw, nothing to say
export const NOTHING_DRAWN: IndicatorStatuses = perIndicator(() => ({
  drawable: false,
  notice: null,
}))

/** Of each indicator, whether it has a line to draw and, if not, why. */
export function indicatorStatuses(lines: PerIndicator<IndicatorLine>): IndicatorStatuses {
  return perIndicator(({ id }) => ({
    drawable: lines[id].segments.length > 0,
    notice: lines[id].notice,
  }))
}

/**
 * What the dropdown's button says: the titles of those on that are drawn,
 * in order (VWAP · 20 · 200), or "ninguno".
 */
export function indicatorSummary(on: IndicatorLayers, statuses: IndicatorStatuses): string {
  const drawn = INDICATORS.filter(({ id }) => on[id] && statuses[id].drawable)
  return drawn.map((indicator) => indicator.title).join(' · ') || 'ninguno'
}

/**
 * The simple moving average of the close over period candles, across
 * sessions: a point at each candle from the period-th on, none with fewer.
 */
export function sma(candles: readonly Candle[], period: number): Segment[] {
  if (candles.length < period) return []
  const points: Point[] = []
  let sum = 0
  candles.forEach((candle, index) => {
    sum += candle.close
    if (index >= period) sum -= candles[index - period].close
    if (index >= period - 1) points.push({ time: candle.time, value: sum / period })
  })
  return [points]
}

/**
 * The volume-weighted mean of the typical price, (high + low + close) / 3,
 * from each session's first candle.
 */
export function vwap(candles: readonly Candle[]): Segment[] {
  const segments = sessions(candles).map((session) => {
    const points: Point[] = []
    let weighted = 0
    let volume = 0
    for (const candle of session) {
      const typical = (candle.high + candle.low + candle.close) / 3
      weighted += typical * (candle.volume ?? 0)
      volume += candle.volume ?? 0
      if (volume > 0) points.push({ time: candle.time, value: weighted / volume })
    }
    return points
  })
  return segments.filter((segment) => segment.length > 0)
}

// The candles of each session, in order: those of each date in ET
function sessions(candles: readonly Candle[]): Candle[][] {
  const starts = sessionStarts(candles.map((candle) => candle.time))
  return [0, ...starts].flatMap((start, index) => {
    const session = candles.slice(start, starts[index] ?? candles.length)
    return session.length > 0 ? [session] : []
  })
}

/**
 * The candles with a live one: it replaces the last if it has its time, or
 * comes after it if it's new; one older than the last changes nothing, as
 * on the chart.
 */
export function withLiveCandle(candles: readonly Candle[], candle: Candle): Candle[] {
  const last = candles.at(-1)
  if (last === undefined || candle.time > last.time) return [...candles, candle]
  if (candle.time === last.time) return [...candles.slice(0, -1), candle]
  return [...candles]
}
