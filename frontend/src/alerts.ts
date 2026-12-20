// The alerts (spec 56, ADR 0023): what the page watches of the tickers its
// charts show live, and what it says of them. Pure but for loadAlertPrefs and
// saveAlertPrefs.

import type { Drawing } from './drawings.ts'
import { DEFAULT_INDICATOR_SETTINGS, INDICATORS, OPEN_MINUTE, rvol, type IndicatorId, type OrMinutes, type Segment } from './indicators.ts'
import { intervalName, intervalSeconds, type Interval } from './interval.ts'
import { isStaleProfile, type LoadedState } from './loaded.ts'
import { sessionAt, type Hours } from './marketStatus.ts'
import { isPremarket } from './premarket.ts'
import { DEFAULT_ALERT_TONE, isAlertTone, type AlertTone } from './alertSound.ts'
import { prefs } from './prefs.ts'
import { MAX_GAP_SECONDS, walls, wallSize, type WallOptions } from './liquidity.ts'
import { isContinuous } from './futures.ts'
import { candleEnd, candleSession, clockET, dateET, futureSessionAt, minuteET } from './time.ts'
import { METRICS, type BookSample, type Candle, type Metric, type MetricProfile } from './types.ts'
import type { ConnectionStatus } from './ws.ts'

// The Alerts menu's switches, one for each kind of alert, in its order. All off at first
export const ALERT_SWITCHES = [
  { id: 'zeroGamma', name: 'Zero gamma' },
  { id: 'majors', name: 'GEX majors' },
  { id: 'vwap', name: 'VWAP' },
  { id: 'openingRange', name: 'Opening range' },
  { id: 'previousDay', name: 'Previous day high/low' },
  { id: 'premarketRange', name: 'Pre-market high/low' },
  { id: 'lines', name: 'Horizontal lines' },
  { id: 'walls', name: 'New liquidity wall' },
  { id: 'wallsGone', name: 'Liquidity wall gone' },
  { id: 'rvol', name: 'RVOL ≥ 2×' },
] as const

export type AlertSwitch = (typeof ALERT_SWITCHES)[number]['id']

export type AlertSwitches = Record<AlertSwitch, boolean>

// What is kept: the switches, and apart from them how an alert is said besides its popup
export type AlertPrefs = AlertSwitches & {
  // Alerts before the 9:30 open too, of a ticker whose source chart shows the pre-market; off at first
  premarket: boolean
  // On at first
  sound: boolean
  // Which of ALERT_TONES it is (spec 57), chosen in the settings
  tone: AlertTone
  // A system notification too, with the window away (notification.ts); off at first
  notify: boolean
  // The alert said aloud too, after its tone (spec 62); off at first
  speak: boolean
  // The voice that says it, chosen in the settings; none is the automatic one
  voice?: string
}

const KEY = 'alerts'

/** What a kept value holds: a switch it keeps no valid value for is off, the sound on. */
export function alertPrefsOf(value: unknown): AlertPrefs {
  const kept = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
  const on = Object.fromEntries(ALERT_SWITCHES.map(({ id }) => [id, kept[id] === true])) as AlertSwitches
  return {
    ...on,
    premarket: kept.premarket === true,
    sound: kept.sound !== false,
    tone: isAlertTone(kept.tone) ? kept.tone : DEFAULT_ALERT_TONE,
    notify: kept.notify === true,
    speak: kept.speak === true,
    ...(typeof kept.voice === 'string' && kept.voice ? { voice: kept.voice } : {}),
  }
}

export function loadAlertPrefs(): AlertPrefs {
  return alertPrefsOf(prefs.get(KEY))
}

/** Keeps them. */
export function saveAlertPrefs(alertPrefs: AlertPrefs) {
  prefs.set(KEY, { version: 1, ...alertPrefs })
}

// What a chart reports of what it shows, as far as the alerts care
export type ShownChart = {
  // The ticker shown: none on an empty chart, a contract's or one loading
  shownSymbol: string | null
  loaded: { interval: Interval; session: string | null } | null
  session: string
  latestSession: string
  profileLabel: string
}

export type WatchedChart = { index: number; symbol: string; interval: Interval }

/** The charts that show a ticker live (not a past session or profile), by their place in the layout. */
export function watchedCharts(charts: readonly (ShownChart | undefined)[]): WatchedChart[] {
  return charts.flatMap((chart, index) => {
    if (!chart?.shownSymbol || !chart.loaded) return []
    const live = chart.loaded.session === null && chart.session === chart.latestSession && chart.profileLabel === ''
    return live ? [{ index, symbol: chart.shownSymbol, interval: chart.loaded.interval }] : []
  })
}

/**
 * A ticker's source chart (Gráfico fuente), whose metric, options and candles
 * its levels come from: of those watching it, the one with the shortest
 * interval, the first in the layout among equals.
 */
export function sourceChart(watched: readonly WatchedChart[], symbol: string): WatchedChart | undefined {
  const [source] = watched
    .filter((chart) => chart.symbol === symbol)
    .sort((a, b) => intervalSeconds(a.interval) - intervalSeconds(b.interval) || a.index - b.index)
  return source
}

/**
 * Whether what is heard of a ticker at now (ms) can alert: IB connected, so
 * its data is live, and the regular session, or the pre-market if wanted for
 * it, which is asked only then.
 */
export function alerting(
  status: ConnectionStatus | null,
  now: number,
  hours: Hours | null,
  premarket: () => boolean = () => false,
): boolean {
  if (status !== 'active') return false
  const session = sessionAt(new Date(now), hours)
  return session === 'open' || (session === 'pre' && premarket())
}

/**
 * The day (ET) of a ticker at now (ms) that its alerts turn at: a stock's date, or a future's session (spec 71),
 * which turns at 18:00 ET and not at midnight.
 */
export function alertDay(symbol: string, now: number): string {
  return isContinuous(symbol) ? futureSessionAt(now) : dateET(new Date(now))
}

/**
 * Whether a chart with these candles shows the pre-market of now's day (ET): its last candle is of it. A future's
 * candles carry their session: it is the one of now (futureSessionAt).
 */
export function showsPremarket(candles: readonly Candle[], now: number): boolean {
  const last = candles.at(-1)
  if (last === undefined || !isPremarket(last)) return false
  return candleSession(last) === (last.session === undefined ? dateET(new Date(now)) : futureSessionAt(now))
}

/** A price level of a ticker: its key tells it apart from the others, its name is what the popup calls it. */
export type AlertLevel = { key: string; name: string; price: number }

/** The levels of a ticker the price passed at once. */
export type CrossingAlert = { symbol: string; direction: 'above' | 'below'; levels: AlertLevel[] }

// What of a GEX profile has levels
type GexProfile = { metrics: Record<Metric, Pick<MetricProfile, 'zero_gamma' | 'majors'>> }

// What a ticker has that its levels come from
export type LevelSources = {
  // Its drawings; undefined until they load
  drawings: readonly Drawing[] | undefined
  // Its live GEX profile and its source chart's metric, and whether that
  // chart has composite bars; none without one
  gex?: { metric: Metric; composite?: boolean; profile: GexProfile } | null
  // Those of its source chart's candles (candleLevels)
  candle?: readonly AlertLevel[]
}

/**
 * What a ticker's GEX levels come from: its live profile, with its source
 * chart's metric. None if that chart doesn't draw it: a daily one draws no
 * GEX, and see isStaleProfile.
 */
export function alertGex<P extends GexProfile & { session_date: string }>(
  { symbol, interval }: Pick<WatchedChart, 'symbol' | 'interval'>,
  profile: P | null | undefined,
  metric: Metric,
  latestSession: string,
  loaded: LoadedState,
): { metric: Metric; profile: P } | null {
  if (interval === '1d' || !profile || isStaleProfile(profile, latestSession, loaded, symbol)) return null
  return { metric, profile }
}

// The zero gamma, and the major levels of the 1st expiration; with composite
// bars, those of both metrics and no zero gamma, as the chart draws them
function gexAlertLevels(on: AlertSwitches, { metric, composite, profile }: NonNullable<LevelSources['gex']>): AlertLevel[] {
  const levels: { key: string; name: string; price: number | null | undefined }[] = []
  if (on.zeroGamma && !composite) {
    levels.push({ key: `zg:${metric}`, name: `ZG ${metric}`, price: profile.metrics[metric].zero_gamma })
  }
  if (on.majors) {
    for (const each of composite ? METRICS : [metric]) {
      const { majors } = profile.metrics[each]
      for (const [sign, price] of [['+', majors[0]?.positive], ['−', majors[0]?.negative]] as const) {
        levels.push({ key: `major:${each}${sign}`, name: `${each}${sign}`, price })
      }
    }
  }
  return levels.filter((level): level is AlertLevel => level.price != null)
}

// A source chart's candles, the live ones too, and what its indicators are worked out with
// `future`: the ticker is a continuous future, whose day is its session (spec 71)
export type CandleSource = { candles: readonly Candle[]; interval: Interval; orMinutes: OrMinutes; future?: boolean }

/**
 * The VWAP, opening range, previous day's and pre-market's levels of the
 * switches that are on (the pre-market's from the 9:30 open: before it they
 * move with the price, which would cross them at each new extreme): the last value indicators.ts gives of each, whether or not the chart
 * draws it. Only those that reach now's day (ET): of candles that stop at an
 * earlier one, they are that day's levels.
 */
export function candleLevels(on: AlertSwitches, { candles, interval, orMinutes, future = false }: CandleSource, now: number): AlertLevel[] {
  const context = { ...DEFAULT_INDICATOR_SETTINGS, orMinutes, interval }
  // A future's day is its session, which its evening began
  const dayOf = (ms: number) => (future ? futureSessionAt(ms) : dateET(new Date(ms)))
  const today = dayOf(now)
  const indicator = (id: IndicatorId) => INDICATORS.find((one) => one.id === id)!
  const level = (key: string, name: string, segments: Segment[]): AlertLevel[] => {
    const last = segments.at(-1)?.at(-1)
    return last && dayOf(last.time * 1000) === today ? [{ key, name, price: last.value }] : []
  }
  const of = (key: string, name: string, id: IndicatorId) => level(key, name, indicator(id).segments(candles, context))
  const pair = (id: IndicatorId, high: [string, string], low: [string, string]) => [
    ...of(...high, id),
    ...level(...low, indicator(id).lower!(candles, context)),
  ]
  return [
    ...(on.vwap ? of('vwap', 'VWAP', 'vwap') : []),
    // The minutes are in the keys: another range is another level
    ...(on.openingRange
      ? [
          ...of(`orh:${orMinutes}`, 'ORH', 'openingRange'),
          ...level(`orl:${orMinutes}`, 'ORL', indicator('openingRange').lower!(candles, context)),
        ]
      : []),
    ...(on.previousDay ? pair('previousDay', ['pdh', 'PDH'], ['pdl', 'PDL']) : []),
    ...(on.premarketRange && rangeSettled(future, now)
      ? future
        ? pair('premarketRange', ['onh', 'ONH'], ['onl', 'ONL'])
        : pair('premarketRange', ['pmh', 'PMH'], ['pml', 'PML'])
      : []),
  ]
}

// Whether the range of the hours before the open (the pre-market's, a future's overnight) stopped moving at now
// (ms): from the 9:30 open, and for a future until the 18:00 that begins its next session
function rangeSettled(future: boolean, now: number): boolean {
  const minute = minuteET(now / 1000)
  return minute >= OPEN_MINUTE && (!future || minute < 18 * 60)
}

// The switches whose levels come from the candles
const CANDLE_SWITCHES = ['vwap', 'openingRange', 'previousDay', 'premarketRange'] as const

// How often a ticker's candles are read, for their levels and for its RVOL
const CANDLE_READ_MS = 1000

/**
 * Each ticker's candleLevels, so that they are not worked out with every
 * price: at most once a second, unless what they come from changes.
 */
export class CandleLevels {
  private tickers = new Map<string, { from: string; at: number; levels: AlertLevel[] }>()

  /** Those at now (ms) of the source chart's ticker; candles is asked for only to work them out. */
  of(
    on: AlertSwitches,
    { index, symbol, interval }: WatchedChart,
    orMinutes: OrMinutes,
    candles: () => readonly Candle[],
    now: number,
  ): AlertLevel[] {
    const switches = CANDLE_SWITCHES.map((id) => on[id])
    if (!switches.includes(true)) return []
    const from = JSON.stringify([index, interval, orMinutes, switches])
    const last = this.tickers.get(symbol)
    if (last?.from === from && now - last.at < CANDLE_READ_MS) return last.levels
    const levels = candleLevels(on, { candles: candles(), interval, orMinutes, future: isContinuous(symbol) }, now)
    this.tickers.set(symbol, { from, at: now, levels })
    return levels
  }
}

/** A ticker's levels of the switches that are on. */
export function alertLevels(on: AlertSwitches, { drawings, gex, candle = [] }: LevelSources): AlertLevel[] {
  const lines = on.lines ? (drawings ?? []) : []
  return [
    ...(gex ? gexAlertLevels(on, gex) : []),
    ...candle,
    ...lines.flatMap((drawing) =>
      drawing.kind === 'hline' ? [{ key: `hline:${drawing.id}`, name: 'line', price: drawing.price }] : [],
    ),
  ]
}

const priceText = (price: number) => price.toFixed(price < 1 ? 4 : 2)
const timeText = (now: number) => `${clockET(now / 1000)} ET`

/** What the popup says of a crossing at now (ms). */
export function crossingText({ symbol, direction, levels }: CrossingAlert, now: number): string {
  const passed = levels.map((level) => `${level.name} ${priceText(level.price)}`).join(', ')
  return `${symbol} crossed ${direction} ${passed} · ${timeText(now)}`
}

// A level's name as it is said; any other is said as it is written
const SPOKEN_NAMES: Record<string, string> = {
  'ZG VOL': 'zero gamma vol',
  'ZG OI': 'zero gamma O I',
  'VOL+': 'positive vol level',
  'VOL−': 'negative vol level',
  'OI+': 'positive O I level',
  'OI−': 'negative O I level',
  VWAP: 'V WAP',
  ORH: 'opening range high',
  ORL: 'opening range low',
  PDH: 'previous day high',
  PDL: 'previous day low',
  PMH: 'pre-market high',
  PML: 'pre-market low',
  ONH: 'overnight high',
  ONL: 'overnight low',
}

/** What the voice says of a crossing (spec 62): the popup's, in words and without the time. */
export function crossingSpeech({ symbol, direction, levels }: CrossingAlert): string {
  const passed = levels.map(({ name, price }) => `${SPOKEN_NAMES[name] ?? name}, ${priceText(price)}`)
  return `${symbol} crossed ${direction} ${passed.join(', and ')}`
}

// A level that alerted does so again once the price has been this far from it
// (a fraction of the level) and this long has passed
export const REARM_DISTANCE = 0.0005
export const REARM_MS = 60_000

type Side = 1 | -1

const sideOf = (price: number, level: number): Side | null =>
  price > level ? 1 : price < level ? -1 : null

// What is remembered of a level: where it was, the side of the last price off
// it (null with none yet), and, if it alerted, when and whether the price has
// been away from it since
type Watched = { at: number; side: Side | null; alerted: { when: number; away: boolean } | null }

type Ticker = { price: number; day: string; levels: Map<string, Watched> }

// What a kind of alert remembers of each ticker watched
class Remembered<T> {
  protected tickers = new Map<string, T>()

  /** Forget the tickers not among symbols. */
  keep(symbols: readonly string[]) {
    for (const symbol of this.tickers.keys()) {
      if (!symbols.includes(symbol)) this.tickers.delete(symbol)
    }
  }

  /** Forget a ticker: what is next heard of it is its baseline. */
  forget(symbol: string) {
    this.tickers.delete(symbol)
  }

  /** Forget everything: what is next heard of each ticker is its baseline. */
  reset() {
    this.tickers.clear()
  }
}

/** Which levels the price of each ticker passes, remembering the side it was on. */
export class Crossings extends Remembered<Ticker> {
  /** A ticker's price at now (ms), with the levels it has now: the alert of those it passed, if any. */
  price(symbol: string, price: number, levels: readonly AlertLevel[], now: number): CrossingAlert | null {
    const heard = this.tickers.get(symbol)
    // Another day's price is another session's: what was passed between them is the opening gap
    const day = alertDay(symbol, now)
    const before = heard?.day === day ? heard : null
    const after = new Map<string, Watched>()
    const crossed: AlertLevel[] = []
    let direction: Side = 1
    for (const level of levels) {
      const was = before?.levels.get(level.key)
      // A level that moved is on the side of the last price, whatever it was before
      const from = !was ? null : was.at === level.price ? was.side : sideOf(before!.price, level.price)
      const side = sideOf(price, level.price)
      let alerted = was?.alerted ?? null
      if (from !== null && side !== null && side !== from) {
        if (!alerted || (alerted.away && now - alerted.when >= REARM_MS)) {
          crossed.push(level)
          direction = side
          alerted = { when: now, away: false }
        }
      }
      if (alerted && Math.abs(price - level.price) >= level.price * REARM_DISTANCE - 1e-9) {
        alerted = { ...alerted, away: true }
      }
      after.set(level.key, { at: level.price, side: side ?? from, alerted })
    }
    this.tickers.set(symbol, { price, day, levels: after })
    if (crossed.length === 0) return null
    crossed.sort((a, b) => (a.price - b.price) * direction)
    return { symbol, direction: direction === 1 ? 'above' : 'below', levels: crossed }
  }
}

/** A wall that appeared in a ticker's book, or one that is gone from it, with the size it last had. */
export type WallAlert = { symbol: string; side: 'bid' | 'ask'; price: number; size: number; gone?: true }

// What a ticker's walls are looked for in: its source chart's samples
// (recorded plus live) and wall options, and the recorded ones as last loaded
export type WallSource = {
  samples: readonly BookSample[]
  recorded: readonly BookSample[] | undefined
  options: WallOptions
}

/** The side of the book of the last sample that has price. */
export function sideAt(samples: readonly BookSample[], price: number): WallAlert['side'] {
  const has = (levels: [number, number][]) => levels.some(([at]) => at === price)
  const last = samples.findLast(({ bids, asks }) => has(bids) || has(asks))
  return last && has(last.asks) ? 'ask' : 'bid'
}

// When the latest run of samples with no gap that would end a wall began
function runStart(samples: readonly BookSample[]): number | undefined {
  let first = samples.length - 1
  while (first > 0 && samples[first].time - samples[first - 1].time <= MAX_GAP_SECONDS) first--
  return samples[first]?.time
}

// Whether the book of a sample goes as far as price on that side: past its
// farthest level, what is there is not known
function reaches({ bids, asks }: BookSample, side: WallAlert['side'], price: number): boolean {
  return side === 'bid' ? bids.some(([at]) => at <= price) : asks.some(([at]) => at >= price)
}

// How long after alerting of a price's wall, new or gone, it can again
export const WALL_REPEAT_MS = 5 * 60_000

// How far from the price, as a fraction of it, a wall can be and still alert
export const WALL_DISTANCE = 0.01

// The price as a sample's book has it: between its best bid and its best ask,
// or the one of the only side it has
function midOf({ bids, asks }: BookSample): number {
  const bid = Math.max(...bids.map(([at]) => at))
  const ask = Math.min(...asks.map(([at]) => at))
  if (!bids.length) return ask
  return asks.length ? (bid + ask) / 2 : bid
}

// What is remembered of a ticker: what its walls were last looked for in, the
// live one of each price (null with no baseline yet) and when each price
// alerted of a new wall and of one gone
type Walled = WallSource & {
  day: string
  live: Map<number, Omit<WallAlert, 'symbol' | 'price'>> | null
  appeared: Map<number, number>
  left: Map<number, number>
}

/** Which prices of each ticker have a live wall and had none, and the other way round. */
export class WallChanges extends Remembered<Walled> {
  /**
   * A ticker's samples at now (ms): the alerts of the walls that appeared and
   * of those gone. The walls are taken without alerting with no baseline: at
   * first, on another day, after a gap in the samples, with the recorded ones
   * loaded again or with other options. There is none until the latest run of
   * samples with no gap lasts as long as a wall, so that one in the book when
   * watching starts, or starts again, is not new. A wall at a price the last
   * sample's book no longer reaches is out of sight, not gone: it is kept as
   * it was. A wall farther than WALL_DISTANCE from the last sample's price
   * does not alert, new or gone, and is remembered like the others, so that
   * the price coming near it does not make it new. The same samples again are
   * nothing.
   */
  look(symbol: string, source: WallSource, now: number): WallAlert[] {
    // A future has no liquidity map, so no wall (ADR 0030)
    if (isContinuous(symbol)) return []
    const { samples, recorded, options } = source
    const was = this.tickers.get(symbol)
    const day = alertDay(symbol, now)
    const comparable =
      was?.day === day &&
      was.recorded === recorded &&
      was.options.floor === options.floor &&
      was.options.minSeconds === options.minSeconds
    if (comparable && was.samples === samples) return []
    const since = runStart(samples)
    const long = since !== undefined && samples.at(-1)!.time - since >= options.minSeconds
    const alive = long ? walls(samples, options).filter((wall) => wall.alive) : []
    const live = long
      ? new Map(alive.map(({ price, size }) => [price, { side: sideAt(samples, price), size }]))
      : null
    // A run that began after the samples last looked at is across a gap from them
    const until = was?.samples.at(-1)?.time
    const before = comparable && since !== undefined && until !== undefined && since <= until ? was.live : null
    const appeared = was?.appeared ?? new Map<number, number>()
    const left = was?.left ?? new Map<number, number>()
    this.tickers.set(symbol, { ...source, day, live, appeared, left })
    if (!before || !live) return []
    const alerts: WallAlert[] = []
    const price = midOf(samples.at(-1)!)
    const alert = (said: Map<number, number>, found: WallAlert) => {
      if (Math.abs(found.price - price) > price * WALL_DISTANCE) return
      if (now - (said.get(found.price) ?? -Infinity) < WALL_REPEAT_MS) return
      said.set(found.price, now)
      alerts.push(found)
    }
    for (const [price, wall] of live) {
      if (!before.has(price)) alert(appeared, { symbol, price, ...wall })
    }
    for (const [price, wall] of before) {
      if (live.has(price)) continue
      if (!reaches(samples.at(-1)!, wall.side, price)) live.set(price, wall)
      else alert(left, { symbol, price, ...wall, gone: true })
    }
    return alerts
  }
}

/** What the popup says of a wall, new or gone, at now (ms). */
export function wallText({ symbol, side, price, size, gone }: WallAlert, now: number): string {
  const what = gone ? `${side} wall gone` : `new ${side} wall`
  return `${symbol} ${what} ${priceText(price)} · ${wallSize(size)} · ${timeText(now)}`
}

/** What the voice says of a wall, new or gone. */
export function wallSpeech({ symbol, side, price, size, gone }: WallAlert): string {
  const what = gone ? `${side} wall gone` : `new ${side} wall`
  const said = wallSize(size).replace('k', ' thousand').replace('M', ' million')
  return `${symbol} ${what} at ${priceText(price)}, ${said}`
}

// The RVOL of the candle in progress that alerts
export const RVOL_ALERT = 2

// What is remembered of a ticker: the candle silenced for being above already
// when watching started, and the one that alerted, until a closed one is below
type Loud = { interval: Interval; at: number; silenced: number | null; alerted: number | null }

/** When the RVOL of each ticker's candle in progress reaches 2×. */
export class RvolAlerts extends Remembered<Loud> {
  /**
   * A ticker's source chart's candles at now (ms): the RVOL to alert of, if
   * any. candles is asked for only to work it out, at most once a second.
   */
  look(symbol: string, interval: Interval, candles: () => readonly Candle[], now: number): number | null {
    // None on daily candles
    if (interval === '1d') return null
    const heard = this.tickers.get(symbol)
    const was = heard?.interval === interval ? heard : null
    if (was && now - was.at < CANDLE_READ_MS) return null
    const list = candles()
    const start = list.at(-1)?.time ?? Infinity
    // Without the candle in progress there is nothing to look at yet
    if (now / 1000 < start || now / 1000 >= candleEnd(start, interval)) return null
    const values = new Map(rvol(list)[0]?.map(({ time, value }) => [time, value]))
    const value = values.get(start) ?? 0
    const high = value >= RVOL_ALERT
    const silenced = was ? was.silenced : high ? start : null
    let alerted = was?.alerted ?? null
    if (alerted !== null) {
      const since = alerted
      const below = list.some(
        ({ time }) => time >= since && time < start && (values.get(time) ?? Infinity) < RVOL_ALERT,
      )
      if (below) alerted = null
    }
    const alerts = high && alerted === null && silenced !== start
    this.tickers.set(symbol, { interval, at: now, silenced, alerted: alerts ? start : alerted })
    return alerts ? value : null
  }
}

/** What the popup says of an RVOL at now (ms). */
export function rvolText(symbol: string, value: number, interval: Interval, now: number): string {
  return `${symbol} RVOL ${value.toFixed(1)}× (${interval}) · ${timeText(now)}`
}

/** What the voice says of an RVOL. */
export function rvolSpeech(symbol: string, value: number, interval: Interval): string {
  return `${symbol} relative volume ${value.toFixed(1)} times, ${intervalName(interval)}`
}
