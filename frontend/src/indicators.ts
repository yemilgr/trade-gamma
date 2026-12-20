// The indicators drawn over the candles, worked out from the candles of the
// interval shown (the one in progress too), as TradingView does

import type { IndicatorLayers } from './indicatorLayers.ts'
import { intervalSeconds, type Interval } from './interval.ts'
import { candleSession, lastSessionLength, minuteET } from './time.ts'
import { isFutureCandles, premarketAllowed, regularCandles } from './premarket.ts'
import type { Candle } from './types.ts'

// A value of an indicator at a candle's time, in Unix seconds
export type Point = { time: number; value: number }

// A stretch of an indicator drawn as one line; nothing is drawn between two
export type Segment = Point[]

export type IndicatorId =
  'vwap' | 'vwapBand' | 'cvd' | 'rvol' | 'ema9' | 'ema21' | 'emaCloud' | 'sma20' | 'sma50' | 'sma200' | 'previousDay' | 'premarketRange' | 'openingRange' | 'atr'

// The percents of the ATR the ATR levels can draw, each on or off
export const ATR_PERCENTS = [25, 50, 75, 100] as const
export type AtrPercent = (typeof ATR_PERCENTS)[number]
export const DEFAULT_ATR_PERCENTS: readonly AtrPercent[] = ATR_PERCENTS

/** The percents value names, in order; all four if it names none valid. */
export function atrPercentsOf(value: unknown): readonly AtrPercent[] {
  if (!Array.isArray(value)) return DEFAULT_ATR_PERCENTS
  const kept = ATR_PERCENTS.filter((percent) => value.includes(percent))
  return kept.length === 0 && value.length > 0 ? DEFAULT_ATR_PERCENTS : kept
}

// What the user chooses of the indicators that have a choice
export const OR_MINUTES = [5, 15, 30] as const
export type OrMinutes = (typeof OR_MINUTES)[number]
// What the moving averages are worked out from: the candles shown or the daily ones
export const MA_SOURCES = ['current', 'daily'] as const
export type MaSource = (typeof MA_SOURCES)[number]
export const DEFAULT_MA_SOURCE: MaSource = 'current'
// The indicators that are moving averages (the EMA cloud's two EMAs too), each with its own source
export const MA_IDS = ['ema9', 'ema21', 'emaCloud', 'sma20', 'sma50', 'sma200'] as const
export type MaId = (typeof MA_IDS)[number]
export type MaSources = Readonly<Record<MaId, MaSource>>
export const DEFAULT_MA_SOURCES: MaSources = Object.fromEntries(
  MA_IDS.map((id) => [id, DEFAULT_MA_SOURCE]),
) as MaSources
export type IndicatorSettings = {
  orMinutes: OrMinutes
  atrPercents: readonly AtrPercent[]
  maSources: MaSources
}
export const DEFAULT_OR_MINUTES: OrMinutes = 15
export const DEFAULT_INDICATOR_SETTINGS: IndicatorSettings = {
  orMinutes: DEFAULT_OR_MINUTES,
  atrPercents: DEFAULT_ATR_PERCENTS,
  maSources: DEFAULT_MA_SOURCES,
}

/** The source value names; the current timeframe if it names none. */
export function maSourceOf(value: unknown): MaSource {
  return MA_SOURCES.find((source) => source === value) ?? DEFAULT_MA_SOURCE
}

/** The source of each moving average a value names; the current timeframe for each it doesn't. */
export function maSourcesOf(value: unknown): MaSources {
  const named = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
  return Object.fromEntries(MA_IDS.map((id) => [id, maSourceOf(named[id])])) as MaSources
}

/** The duration value names; 15 if it names none. */
export function orMinutesOf(value: unknown): OrMinutes {
  return OR_MINUTES.find((minutes) => minutes === value) ?? DEFAULT_OR_MINUTES
}
// What an indicator is worked out with besides the candles
// `daily`: the ticker's daily candles, for the moving averages on the daily source
export type IndicatorContext = IndicatorSettings & {
  interval: Interval
  daily?: readonly Candle[]
}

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
  // Its line's dash pattern in pixels; none for a solid line
  dash?: readonly number[]
  // Not a line: it colors the volume bars (`segments` holds its value at each candle)
  bars?: true
  // Not drawn over the candles: a line in a pane of its own under them (`segments` is its line)
  pane?: true
  // What the dropdown says of it on hover
  tooltip?: string
  // A filled band's lower edge, `segments` its upper one; with `pair`, the low line
  lower?: (candles: readonly Candle[], context: IndicatorContext) => Segment[]
  // Two lines instead of a band, the high (`segments`) and the low (`lower`): their labels
  pair?: readonly [high: string, low: string]
  // Those of the lines over a future's candles (spec 71), where they are another range's
  futurePair?: readonly [high: string, low: string]
  // Several lines, each with its own axis label, instead of one: `segments` is the main one
  levels?: (candles: readonly Candle[], context: IndicatorContext) => AtrLevel[]
  // A band that changes color: the CSS variable of its color while bearish
  // (`color` is the bullish one) and the state of each of its stretches
  downColor?: string
  tones?: (candles: readonly Candle[], context: IndicatorContext) => Tone[]
  // Its stretches over these candles, in time order
  segments: (candles: readonly Candle[], context: IndicatorContext) => Segment[]
  // Why it has none over candles that are there, at this interval
  notice: (interval: Interval, candles: readonly Candle[], settings: IndicatorSettings) => Notice
}

// The state of one stretch of a cloud
export type Tone = 'up' | 'down'

// A moving average's stretches: of the candles shown, or of the daily ones as a step line per session
function averageOf(
  id: MaId,
  kind: 'sma' | 'ema',
  period: number,
  candles: readonly Candle[],
  context: IndicatorContext,
): Segment[] {
  if (isDaily(id, context.interval, context)) return dailyAverage(context.daily ?? [], candles, kind, period)
  return (kind === 'sma' ? sma : ema)(candles, period)
}

// Whether this moving average is worked out from daily candles (on a 1d chart they are the current ones)
function isDaily(id: MaId, interval: Interval, { maSources }: IndicatorSettings): boolean {
  return maSources[id] === 'daily' && interval !== '1d'
}

// Why a moving average has no line over candles that are there
function averageNotice(id: MaId, interval: Interval, settings: IndicatorSettings): Notice {
  return {
    text: isDaily(id, interval, settings) ? 'too few daily candles' : `too few candles at ${interval}`,
    disables: false,
  }
}

function movingAverage(period: 20 | 50 | 200): Indicator {
  const id = `sma${period}` as const
  return {
    id,
    name: `SMA ${period}`,
    title: String(period),
    color: `--indicator-sma${period}`,
    segments: (candles, context) => averageOf(id, 'sma', period, candles, context),
    // Fewer candles than its period
    notice: (interval, _candles, settings) => averageNotice(id, interval, settings),
  }
}

function exponentialAverage(period: 9 | 21): Indicator {
  const id = `ema${period}` as const
  return {
    id,
    name: `EMA ${period}`,
    title: `EMA ${period}`,
    color: `--indicator-ema${period}`,
    dash: [4, 3],
    segments: (candles, context) => averageOf(id, 'ema', period, candles, context),
    notice: (interval, _candles, settings) => averageNotice(id, interval, settings),
  }
}

// What a day's candles can't have: a session's own VWAP or opening range
function intradayOnly(interval: Interval): Notice | null {
  return interval === '1d' ? { text: 'not on 1d', disables: true } : null
}

// The session's, from each one's first candle; none for an index, whose candles have no volume
const SESSION_VWAP: Indicator = {
  id: 'vwap',
  name: 'VWAP',
  title: 'VWAP',
  color: '--indicator-vwap',
  segments: (candles, { interval }) => (interval === '1d' ? [] : vwap(candles)),
  notice: (interval) => intradayOnly(interval) ?? { text: 'no volume', disables: true },
}

// One standard deviation either side of the VWAP, filled; the VWAP line has its own switch
const VWAP_BAND: Indicator = {
  id: 'vwapBand',
  name: 'VWAP ±1σ',
  title: 'VWAP σ',
  color: '--indicator-vwap-band',
  segments: (candles, { interval }) => (interval === '1d' ? [] : vwapBands(candles).upper),
  lower: (candles, { interval }) => (interval === '1d' ? [] : vwapBands(candles).lower),
  notice: (interval) => intradayOnly(interval) ?? { text: 'no volume', disables: true },
}

// The running sum of the candles' estimated deltas, in a pane of its own; none for an index, whose candles have no volume
const CUMULATIVE_DELTA: Indicator = {
  id: 'cvd',
  name: 'CVD',
  title: 'CVD',
  color: '--indicator-cvd',
  pane: true,
  segments: (candles, { interval }) => (interval === '1d' ? [] : cvd(candles)),
  notice: (interval) => intradayOnly(interval) ?? { text: 'no volume', disables: true },
}

// A candle's volume over the mean of the candles at its time of day in earlier sessions
const RELATIVE_VOLUME: Indicator = {
  id: 'rvol',
  name: 'RVOL',
  title: 'RVOL',
  color: '--rvol-high',
  bars: true,
  segments: (candles) => rvol(candles),
  // Disabled only when no candle has volume (an index)
  notice: () => ({ text: 'no data', disables: false }),
}

// The cloud of the EMAs on the cloud's own source: on the daily one, each session's own flat levels
function cloudOf(candles: readonly Candle[], context: IndicatorContext) {
  if (!isDaily('emaCloud', context.interval, context)) return emaCloud(candles)
  const fast = averageOf('emaCloud', 'ema', 9, candles, context)
  const slow = averageOf('emaCloud', 'ema', 21, candles, context)
  const out = { upper: [] as Segment[], lower: [] as Segment[], tones: [] as Tone[] }
  fast.forEach((segment) => {
    const cloud = cloudBetween(segment, slow.find((other) => other[0].time === segment[0].time))
    out.upper.push(...cloud.upper)
    out.lower.push(...cloud.lower)
    out.tones.push(...cloud.tones)
  })
  return out
}

// Between the EMA 9 and the EMA 21, green while bullish and red while bearish
const EMA_CLOUD: Indicator = {
  id: 'emaCloud',
  name: 'EMA Cloud',
  title: 'EMA Cloud',
  color: '--indicator-ema-cloud-up',
  downColor: '--indicator-ema-cloud-down',
  segments: (candles, context) => cloudOf(candles, context).upper,
  lower: (candles, context) => cloudOf(candles, context).lower,
  tones: (candles, context) => cloudOf(candles, context).tones,
  notice: (interval, _candles, settings) => ({ ...averageNotice('emaCloud', interval, settings), disables: true }),
}

// The high and the low of the session before the last one's
const PREVIOUS_DAY: Indicator = {
  id: 'previousDay',
  name: 'PDH/PDL',
  title: 'PDH/PDL',
  color: '--indicator-pd',
  dash: [6, 4],
  pair: ['PDH', 'PDL'],
  segments: (candles, { interval }) => (interval === '1d' ? [] : previousDayLevels(candles).pdh),
  lower: (candles, { interval }) => (interval === '1d' ? [] : previousDayLevels(candles).pdl),
  notice: (interval) => intradayOnly(interval) ?? { text: 'no previous session', disables: true },
}

/** The labels of an indicator's high and low lines over these candles: a future's (spec 71) may be another range's. */
export function pairOf(indicator: Indicator, candles: readonly Candle[]): readonly [string, string] | undefined {
  return isFutureCandles(candles) ? (indicator.futurePair ?? indicator.pair) : indicator.pair
}

// The high and the low of the last session's pre-market, there only while its candles are (spec 30); over a
// future's candles, those of its overnight before the regular open (spec 71)
const PREMARKET_RANGE: Indicator = {
  id: 'premarketRange',
  name: 'PMH/PML',
  title: 'PMH/PML',
  color: '--indicator-pm',
  dash: [6, 4],
  pair: ['PMH', 'PML'],
  futurePair: ['ONH', 'ONL'],
  segments: (candles) => (isFutureCandles(candles) ? overnightLevels(candles).onh : premarketLevels(candles).pmh),
  lower: (candles) => (isFutureCandles(candles) ? overnightLevels(candles).onl : premarketLevels(candles).pml),
  notice: (interval, candles) =>
    intradayOnly(interval) ??
    (isFutureCandles(candles)
      ? { text: 'needs overnight candles', disables: true }
      : {
          text: premarketAllowed(interval) ? 'needs pre-market candles' : `not on ${interval}`,
          disables: true,
        }),
}

const OPENING_RANGE: Indicator = {
  id: 'openingRange',
  name: 'OR',
  title: 'OR',
  color: '--indicator-or',
  dash: [6, 4],
  pair: ['ORH', 'ORL'],
  segments: (candles, { orMinutes, interval }) =>
    interval === '1d' ? [] : openingRange(candles, orMinutes, interval).high,
  lower: (candles, { orMinutes, interval }) =>
    interval === '1d' ? [] : openingRange(candles, orMinutes, interval).low,
  notice: (interval, candles, { orMinutes }) => {
    const intraday = intradayOnly(interval)
    if (intraday) return intraday
    const { status } = openingRange(candles, orMinutes, interval)
    switch (status.state) {
      case 'forming':
        return { text: `forming until ${status.until}`, disables: false }
      case 'not-divisible':
        return { text: `range doesn't fit ${interval} candles`, disables: true }
      default:
        return { text: 'no opening candles', disables: false }
    }
  },
}

// The previous close and the percents of the ATR either side of it
const ATR_LEVELS: Indicator = {
  id: 'atr',
  name: 'ATR',
  title: 'ATR',
  color: '--indicator-atr',
  dash: [6, 4],
  segments: (candles, { atrPercents, interval, daily = [] }) =>
    interval === '1d'
      ? []
      : (atrLevels(candles, daily, atrPercents).levels.find((level) => level.label === 'PC')?.segments ?? []),
  levels: (candles, { atrPercents, interval, daily = [] }) =>
    interval === '1d' ? [] : atrLevels(candles, daily, atrPercents).levels,
  // Until the daily candles load, and for a ticker with less than 15 days of them
  notice: (interval) => intradayOnly(interval) ?? { text: 'needs 15 daily candles', disables: false },
}

// In the dropdown's order, and its summary's
export const INDICATORS: readonly Indicator[] = [
  SESSION_VWAP,
  VWAP_BAND,
  CUMULATIVE_DELTA,
  RELATIVE_VOLUME,
  exponentialAverage(9),
  exponentialAverage(21),
  EMA_CLOUD,
  movingAverage(20),
  movingAverage(50),
  movingAverage(200),
  PREVIOUS_DAY,
  PREMARKET_RANGE,
  OPENING_RANGE,
  ATR_LEVELS,
]

// How the dropdown groups the indicators by likeness; the VWAP's band is shown on the VWAP's own line
export const INDICATOR_GROUPS: readonly { title: string; ids: readonly IndicatorId[] }[] = [
  { title: 'Volume', ids: ['vwap', 'cvd', 'rvol'] },
  { title: 'Moving averages', ids: ['ema9', 'ema21', 'emaCloud', 'sma20', 'sma50', 'sma200'] },
  { title: 'Levels', ids: ['previousDay', 'premarketRange', 'openingRange', 'atr'] },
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
export type IndicatorLine = { segments: Segment[]; notice: Notice | null; value?: number }

/**
 * What each indicator draws over these candles (those on the chart, the
 * live ones too) at this interval: with no candles, while a ticker loads,
 * nothing and no notice.
 */
export function indicatorLines(
  allCandles: readonly Candle[],
  interval: Interval,
  settings: IndicatorSettings = DEFAULT_INDICATOR_SETTINGS,
  daily?: readonly Candle[],
  // Only these are worked out, the rest drawing nothing and saying nothing (a live tick needs the lines on alone)
  wanted?: (indicator: Indicator) => boolean,
): PerIndicator<IndicatorLine> {
  // The pre-market candles (spec 30) are there only when the setting is on, and count for the indicators that
  // are of the whole day; the opening range, the previous day's levels and the previous close are of the regular hours
  const candles = allCandles
  const context = { ...settings, interval, daily }
  return perIndicator((indicator) => {
    if (wanted && !wanted(indicator)) return { segments: [], notice: null }
    const segments = indicator.segments(candles, context)
    const drawsNothing = candles.length > 0 && segments.length === 0
    // The ATR levels' headline number, for what's compared with it
    const value = indicator.id === 'atr' && interval !== '1d' ? atr(daily ?? [], candles) : null
    return {
      segments,
      notice: drawsNothing ? indicator.notice(interval, candles, settings) : null,
      ...(value === null ? {} : { value }),
    }
  })
}

// What the dropdown knows of an indicator over the candles on the chart
export type IndicatorStatus = { drawable: boolean; notice: Notice | null; value?: number }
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
    ...(lines[id].value === undefined ? {} : { value: lines[id].value }),
  }))
}

/**
 * What the dropdown's button says: the titles of those on that are drawn,
 * in order (VWAP · 20 · 200), or "ninguno".
 */
export function indicatorSummary(
  on: IndicatorLayers,
  statuses: IndicatorStatuses,
  settings: IndicatorSettings = DEFAULT_INDICATOR_SETTINGS,
): string {
  // The band is the VWAP's, on its line, so it names nothing of its own
  const drawn = INDICATORS.filter(({ id }) => id !== 'vwapBand' && on[id] && statuses[id].drawable)
  return drawn.map((indicator) => titleOf(indicator, settings)).join(' · ') || 'none'
}

/** An indicator's title, with the choice it carries (OR 15). */
export function titleOf(indicator: Indicator, settings: IndicatorSettings = DEFAULT_INDICATOR_SETTINGS): string {
  return indicator.id === 'openingRange' ? `${indicator.title} ${settings.orMinutes}` : indicator.title
}

// The 9:30 ET open, in minutes from midnight
export const OPEN_MINUTE = 9 * 60 + 30

export type OpeningRangeStatus =
  | { state: 'ready' }
  | { state: 'forming'; until: string }
  | { state: 'no-candles' }
  | { state: 'not-divisible' }

/**
 * The high and the low of the first `minutes` of the last session, from 9:30
 * ET, each as a level from the first candle after them to the last one: none
 * while the window forms, with no candle at the open, or when the candles of
 * this interval don't divide it, so it is never inexact. The regular hours'
 * candles alone, so the premarket doesn't count.
 */
export function openingRange(
  candles: readonly Candle[],
  minutes: number,
  interval: Interval,
): { high: Segment[]; low: Segment[]; status: OpeningRangeStatus } {
  const none = (status: OpeningRangeStatus) => ({ high: [], low: [], status })
  if (minutes % (intervalSeconds(interval) / 60) !== 0) return none({ state: 'not-divisible' })
  // Counted from the 9:30 open: the pre-market candles don't enter
  const session = lastSession(regularCandles(candles))
  if (session.length === 0 || minuteET(session[0].time) !== OPEN_MINUTE) {
    return none({ state: 'no-candles' })
  }
  const end = OPEN_MINUTE + minutes
  const inside = session.filter((candle) => minuteET(candle.time) < end)
  const after = session.slice(inside.length)
  if (after.length === 0) {
    const pad = (value: number) => String(value).padStart(2, '0')
    return none({ state: 'forming', until: `${pad(Math.floor(end / 60))}:${pad(end % 60)}` })
  }
  const level = (value: number): Segment[] => {
    const from = after[0].time
    const to = after[after.length - 1].time
    return [
      from === to
        ? [{ time: from, value }]
        : [
          { time: from, value },
          { time: to, value },
        ],
    ]
  }
  return {
    high: level(Math.max(...inside.map((candle) => candle.high))),
    low: level(Math.min(...inside.map((candle) => candle.low))),
    status: { state: 'ready' },
  }
}

/**
 * The relative volume of each candle: its volume over the mean volume of the
 * candles at the same time of day (ET) in the last maxSessions earlier
 * sessions (candleSession). A candle gets none without volume, with fewer
 * than minSessions earlier sessions to compare, or when their mean is 0. One
 * stretch.
 */
export function rvol(candles: readonly Candle[], minSessions = 5, maxSessions = 20): Segment[] {
  const history = new Map<number, number[]>()
  const points: Point[] = []
  // The session in progress: its volumes join the history once it's over
  let session = ''
  let today: [number, number][] = []
  const closeSession = () => {
    for (const [minute, volume] of today) {
      const kept = history.get(minute)
      if (kept) kept.push(volume)
      else history.set(minute, [volume])
    }
    today = []
  }
  for (const candle of candles) {
    const { time, volume } = candle
    const candleOf = candleSession(candle)
    if (candleOf !== session) {
      closeSession()
      session = candleOf
    }
    const minute = minuteET(time)
    if (volume === null) continue
    const before = history.get(minute)?.slice(-maxSessions)
    if (before && before.length >= minSessions) {
      const mean = before.reduce((sum, v) => sum + v, 0) / before.length
      if (mean > 0) points.push({ time, value: volume / mean })
    }
    today.push([minute, volume])
  }
  return points.length > 0 ? [points] : []
}

/** How unusual a relative volume is: from 1.5× elevated, from 3× high. */
export function rvolBucket(value: number): 'normal' | 'elevated' | 'high' {
  return value >= 3 ? 'high' : value >= 1.5 ? 'elevated' : 'normal'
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
 * The exponential moving average of the close over period candles, across
 * sessions, seeded as TradingView does with the simple average of the first
 * period closes: a point at each candle from the period-th on, none with fewer.
 */
export function ema(candles: readonly Candle[], period: number): Segment[] {
  if (candles.length < period) return []
  const k = 2 / (period + 1)
  let value = 0
  for (let i = 0; i < period; i++) value += candles[i].close
  value /= period
  const points: Point[] = [{ time: candles[period - 1].time, value }]
  for (let i = period; i < candles.length; i++) {
    value = candles[i].close * k + value * (1 - k)
    points.push({ time: candles[i].time, value })
  }
  return [points]
}

/**
 * A moving average of the daily candles seen from intraday ones: each session
 * of `candles` (candleSession, its pre-market too) is a flat stretch at the value
 * the average had at the close of the last daily bar before that date, so a
 * session never sees its own day (no lookahead). No stretch for a session
 * with no such value (fewer than `period` daily bars before it).
 */
export function dailyAverage(
  daily: readonly Candle[],
  candles: readonly Candle[],
  kind: 'sma' | 'ema',
  period: number,
): Segment[] {
  const average = (kind === 'sma' ? sma : ema)(daily, period)[0] ?? []
  // Each point of the average is at a daily bar's time, so of that bar's session
  const sessionAt = new Map(daily.map((bar) => [bar.time, candleSession(bar)]))
  const days = average.map(({ time, value }) => ({ session: sessionAt.get(time)!, value }))
  const out: Segment[] = []
  let session: string | null = null
  let value: number | null = null
  let stretch: Segment = []
  for (const candle of candles) {
    const { time } = candle
    const candleOf = candleSession(candle)
    if (candleOf !== session) {
      session = candleOf
      // The last day before this session (ISO dates compare as text)
      value = days.findLast((day) => day.session < candleOf)?.value ?? null
      stretch = []
      if (value !== null) out.push(stretch)
    }
    if (value !== null) stretch.push({ time, value })
  }
  return out
}

/**
 * The cloud between the EMA 9 and the EMA 21, from the candle where both
 * exist, as TradingView draws it: bullish while the EMA 9 is over the EMA 21,
 * bearish while it is under, changing at the crossing. Each stretch has one
 * tone; two that meet share the crossing's point, interpolated between the two
 * candles it falls between, so its time may lie between candles.
 */
export function emaCloud(candles: readonly Candle[]): {
  upper: Segment[]
  lower: Segment[]
  tones: Tone[]
} {
  return cloudBetween(ema(candles, 9)[0], ema(candles, 21)[0])
}

/** The cloud between two lines, as emaCloud's: none if either is missing. */
export function cloudBetween(
  fast: Segment | undefined,
  slow: Segment | undefined,
): { upper: Segment[]; lower: Segment[]; tones: Tone[] } {
  const out = { upper: [] as Segment[], lower: [] as Segment[], tones: [] as Tone[] }
  if (!fast || !slow) return out
  const fastAt = new Map(fast.map((p) => [p.time, p.value]))
  let tone: Tone | null = null
  let previous: { time: number; fast: number; slow: number } | null = null
  const push = (time: number, a: number, b: number) => {
    out.upper.at(-1)!.push({ time, value: Math.max(a, b) })
    out.lower.at(-1)!.push({ time, value: Math.min(a, b) })
  }
  for (const { time, value: slowValue } of slow) {
    const fastValue = fastAt.get(time)!
    const next: Tone | null = fastValue > slowValue ? 'up' : fastValue < slowValue ? 'down' : tone
    if (next === null) continue
    if (next !== tone) {
      out.upper.push([])
      out.lower.push([])
      out.tones.push(next)
      if (tone !== null && previous) {
        const before = previous.fast - previous.slow
        const after = fastValue - slowValue
        const t = before === after ? 1 : before / (before - after)
        const at = previous.time + t * (time - previous.time)
        const level = previous.fast + t * (fastValue - previous.fast)
        // Closes the stretch before and opens this one
        out.upper.at(-2)!.push({ time: at, value: level })
        out.lower.at(-2)!.push({ time: at, value: level })
        push(at, level, level)
      }
      tone = next
    }
    push(time, fastValue, slowValue)
    previous = { time, fast: fastValue, slow: slowValue }
  }
  return out
}

/**
 * The volume-weighted mean of the typical price, (high + low + close) / 3,
 * from the last session's first candle: that session's alone.
 */
export function vwap(candles: readonly Candle[]): Segment[] {
  const points = sessionVwap(candles).map(({ time, mean }) => ({
    time,
    value: mean,
  }))
  return points.length > 0 ? [points] : []
}

/**
 * The VWAP's edges one standard deviation away, the volume-weighted deviation
 * of the typical price from the VWAP as TradingView works it out:
 * sqrt(Σ(v·x²) / Σv − vwap²). Same candles and points as vwap.
 */
export function vwapBands(candles: readonly Candle[]): {
  upper: Segment[]
  lower: Segment[]
} {
  const stats = sessionVwap(candles)
  if (stats.length === 0) return { upper: [], lower: [] }
  return {
    upper: [stats.map(({ time, mean, sigma }) => ({ time, value: mean + sigma }))],
    lower: [stats.map(({ time, mean, sigma }) => ({ time, value: mean - sigma }))],
  }
}

/**
 * The estimated cumulative volume delta of the last session: at each candle
 * the running sum of its delta, its volume times where it closed in its range
 * (+1 at the high, -1 at the low); with no range, by its close against its
 * open. IB's candles don't say who was the aggressor, so this is an estimate.
 * Starts from zero at the session's first candle (the pre-market's, if
 * shown), as the VWAP; none until a candle with volume.
 */
export function cvd(candles: readonly Candle[]): Segment[] {
  const points: Segment = []
  let sum = 0
  let volume = 0
  for (const candle of lastSession(candles)) {
    const shares = candle.volume ?? 0
    const range = candle.high - candle.low
    const share =
      range > 0
        ? (2 * (candle.close - candle.low)) / range - 1
        : Math.sign(candle.close - candle.open)
    sum += shares * share
    volume += shares
    if (volume > 0) points.push({ time: candle.time, value: sum })
  }
  return points.length > 0 ? [points] : []
}

// The VWAP and its deviation at each candle of the last session with volume so far
function sessionVwap(candles: readonly Candle[]): { time: number; mean: number; sigma: number }[] {
  const stats: { time: number; mean: number; sigma: number }[] = []
  let weighted = 0
  let squares = 0
  let volume = 0
  for (const candle of lastSession(candles)) {
    const typical = (candle.high + candle.low + candle.close) / 3
    const shares = candle.volume ?? 0
    weighted += typical * shares
    squares += typical * typical * shares
    volume += shares
    if (volume > 0) {
      const mean = weighted / volume
      stats.push({
        time: candle.time,
        mean,
        sigma: Math.sqrt(Math.max(0, squares / volume - mean * mean)),
      })
    }
  }
  return stats
}

// The candles of the last one's session
function lastSession(candles: readonly Candle[]): readonly Candle[] {
  return candles.slice(candles.length - lastSessionLength(candles))
}

/**
 * The high and the low of the session before the last one's (candleSession),
 * each as a level from the last session's first candle (its pre-market's, if
 * shown) to its last; none with no session before. The previous session's
 * levels are of its regular hours: its pre-market doesn't count.
 */
export function previousDayLevels(candles: readonly Candle[]): {
  pdh: Segment[]
  pdl: Segment[]
} {
  const none = { pdh: [], pdl: [] }
  const length = lastSessionLength(candles)
  const before = candles.slice(0, candles.length - length)
  const previousLength = lastSessionLength(before)
  if (previousLength === 0) return none
  const previous = regularCandles(before.slice(before.length - previousLength))
  if (previous.length === 0) return none
  const high = Math.max(...previous.map((candle) => candle.high))
  const low = Math.min(...previous.map((candle) => candle.low))
  const today = candles.slice(candles.length - length)
  const from = today[0].time
  const to = today[today.length - 1].time
  const level = (value: number): Segment[] => [
    from === to
      ? [{ time: from, value }]
      : [
        { time: from, value },
        { time: to, value },
      ],
  ]
  return { pdh: level(high), pdl: level(low) }
}

// A level as a stretch from a session's first candle to its last
function levelOver(session: readonly Candle[], value: number): Segment[] {
  const from = session[0].time
  const to = session[session.length - 1].time
  return [from === to ? [{ time: from, value }] : [{ time: from, value }, { time: to, value }]]
}

/**
 * The high and the low of the last session's pre-market candles, each as a
 * level from that session's first candle to its last: they move while the
 * pre-market runs. None without them, and none for a future, whose overnight
 * is another range (overnightLevels).
 */
export function premarketLevels(candles: readonly Candle[]): {
  pmh: Segment[]
  pml: Segment[]
} {
  const session = lastSession(candles)
  const premarket = session.filter((candle) => candle.premarket === true)
  if (premarket.length === 0) return { pmh: [], pml: [] }
  return {
    pmh: levelOver(session, Math.max(...premarket.map((candle) => candle.high))),
    pml: levelOver(session, Math.min(...premarket.map((candle) => candle.low))),
  }
}

/**
 * The high and the low of a future's overnight (spec 71): the overnight
 * candles of the last session before its regular open (those after the
 * close are not of this range), each as a level from the session's first
 * candle to its last. They move while the night runs. None without them.
 */
export function overnightLevels(candles: readonly Candle[]): {
  onh: Segment[]
  onl: Segment[]
} {
  const session = lastSession(candles)
  const open = session.findIndex((candle) => candle.overnight !== true)
  const night = session.slice(0, open < 0 ? session.length : open).filter((candle) => candle.overnight === true)
  if (night.length === 0) return { onh: [], onl: [] }
  return {
    onh: levelOver(session, Math.max(...night.map((candle) => candle.high))),
    onl: levelOver(session, Math.min(...night.map((candle) => candle.low))),
  }
}

// The ATR's period, in daily bars
const ATR_PERIOD = 14

// The ticker's daily bars before the last session of the candles (candleSession), in order: a session never
// sees its own day, the one in progress included
function dailiesBefore(daily: readonly Candle[], candles: readonly Candle[]): readonly Candle[] {
  const last = candles.at(-1)
  if (!last) return []
  const session = candleSession(last)
  // ISO dates compare as text
  return daily.filter((bar) => candleSession(bar) < session)
}

/**
 * The average true range as of the previous close, as TradingView's
 * `ta.atr(14)` on daily bars: from the ticker's daily bars (IB's, regular
 * hours) before the last session of `candles`, each one's true range with its
 * gap from the close before, seeded with the simple mean of the first 14 and
 * smoothed by Wilder's over every bar after (about a year of them, so the seed
 * no longer counts). None with fewer than 15 daily bars (14 ranges and the
 * close the first of them gaps from).
 */
export function atr(daily: readonly Candle[], candles: readonly Candle[]): number | null {
  const bars = dailiesBefore(daily, candles)
  if (bars.length < ATR_PERIOD + 1) return null
  const ranges = bars.slice(1).map((bar, i) => {
    const previous = bars[i].close
    return Math.max(bar.high - bar.low, Math.abs(bar.high - previous), Math.abs(bar.low - previous))
  })
  let value = ranges.slice(0, ATR_PERIOD).reduce((sum, range) => sum + range, 0) / ATR_PERIOD
  for (const range of ranges.slice(ATR_PERIOD)) value = (value * (ATR_PERIOD - 1) + range) / ATR_PERIOD
  return value
}

export type AtrStatus = 'ready' | 'too-few-days'

// One line of the ATR levels: the previous close or a percent of the ATR from it
// (`percent` is null for the previous close itself)
export type AtrLevel = { label: string; percent: AtrPercent | null; segments: Segment[] }

/** What a level is called on the axis: +25%, −50%, +1 ATR, −1 ATR. */
export function atrLabel(percent: number, side: 'up' | 'down'): string {
  const sign = side === 'up' ? '+' : '−'
  return percent === 100 ? `${sign}1 ATR` : `${sign}${percent}%`
}

/**
 * The previous close (the official close of the last daily bar before the
 * last session) and, for each chosen percent, the levels that percent of the
 * ATR above and below it, from the top down. Each is a stretch from the last
 * session's first candle to its last. None without 15 daily bars before it.
 */
export function atrLevels(
  candles: readonly Candle[],
  daily: readonly Candle[],
  percents: readonly AtrPercent[],
): { status: AtrStatus; levels: AtrLevel[] } {
  const range = atr(daily, candles)
  if (range === null) return { status: 'too-few-days', levels: [] }
  const close = dailiesBefore(daily, candles).at(-1)!.close
  const session = lastSession(candles)
  const from = session[0].time
  const to = session[session.length - 1].time
  const level = (label: string, value: number, percent: AtrPercent | null = null): AtrLevel => ({
    label,
    percent,
    segments: [from === to ? [{ time: from, value }] : [{ time: from, value }, { time: to, value }]],
  })
  const ascending = [...percents].sort((a, b) => a - b)
  return {
    status: 'ready',
    levels: [
      ...[...ascending].reverse().map((p) => level(atrLabel(p, 'up'), close + (range * p) / 100, p)),
      level('PC', close),
      ...ascending.map((p) => level(atrLabel(p, 'down'), close - (range * p) / 100, p)),
    ],
  }
}

/**
 * What the legend says to compare the ATR with the expected move, both in
 * dollars: `ATR 3.20 · EM 3.90 (122% of ATR)`; none without either.
 */
export function atrVsExpectedMove(atrValue: number | null, expectedMove: number | null): string | null {
  if (atrValue === null || expectedMove === null || atrValue <= 0) return null
  const percent = Math.round((expectedMove / atrValue) * 100)
  return `ATR ${atrValue.toFixed(2)} · EM ${expectedMove.toFixed(2)} (${percent}% of ATR)`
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
