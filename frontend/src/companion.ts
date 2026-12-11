// The trading companion's page side (spec 57, ADR 0024): the market briefing
// it is asked to judge, built here since the candle levels and walls are only
// worked out in the page (as in ADR 0023), and its recommendation cards. Pure
// but for loadCompanionOpen and saveCompanionOpen.

import { alertGex, alerting, candleLevels, sideAt } from './alerts.ts'
import type { Drawing } from './drawings.ts'
import { atr, openingRange, rvol, type OrMinutes } from './indicators.ts'
import { intervalSeconds, type Interval } from './interval.ts'
import { walls, type WallOptions } from './liquidity.ts'
import type { LoadedState } from './loaded.ts'
import type { Hours } from './marketStatus.ts'
import { prefs } from './prefs.ts'
import { regularCandles } from './premarket.ts'
import { dateET, timeET } from './time.ts'
import type { BookSample, Candle, Metric, MetricProfile } from './types.ts'
import type { ConnectionStatus } from './ws.ts'

export type Recommendation = {
  action: 'Wait' | 'Open Long' | 'Open Short' | 'Take partial' | 'Close' | 'Move stop'
  entry: number | null
  stop: number | null
  target: number | null
  invalidation: string
  rule: string
  confidence: 'low' | 'medium' | 'high'
  why: string
}

/** A recommendation as the panel shows it: of a ticker, at a time (ms) and at its price then. */
export type Card = Recommendation & { id: string; symbol: string; time: number; price: number }

// What of a GEX profile goes in the briefing
type GexProfile = {
  ts: string
  session_date: string
  expirations: readonly { expected_move: number | null }[]
  metrics: Record<Metric, Pick<MetricProfile, 'zero_gamma' | 'majors'> & { net_gex: { total: number } }>
}

/** What a ticker's briefing is built from: its source chart's data. */
export type BriefingSource = {
  symbol: string
  interval: Interval
  candles: readonly Candle[]
  // Its last live price; null with none heard
  price: number | null
  // Whether the chart shows an opening range, and of how many minutes
  orShown: boolean
  orMinutes: OrMinutes
  // Its live GEX profile, the chart's metric and latest session, and the tickers loaded
  profile: GexProfile | null
  metric: Metric
  latestSession: string
  loaded: LoadedState
  // Its book's samples, recorded plus live; null with none
  samples: readonly BookSample[] | null
  wallOptions: WallOptions
  // Its drawings; undefined until they load
  drawings: readonly Drawing[] | undefined
  // The day's cards, the newest first
  previous: readonly Card[]
}

const CANDLES = 60
const DEFAULT_RANGE: OrMinutes = 15
const STALE_GEX_MINUTES = 5
const STALE_BOOK_SECONDS = 60
const PREVIOUS = 5

const NO_LEVEL_SWITCHES = {
  zeroGamma: false,
  majors: false,
  lines: false,
  walls: false,
  rvol: false,
}

const round4 = (value: number) => Math.round(value * 10_000) / 10_000

const candleRow = ({ time, open, high, low, close, volume }: Candle) =>
  `${dateET(new Date(time * 1000)).slice(5)} ${timeET(time)},${open},${high},${low},${close},${volume ?? ''}`

/**
 * The market briefing of a ticker at now (ms). What it lacks, or has stale, is
 * said in missing: nothing is left out in silence.
 */
export function buildBriefing(source: BriefingSource, now: number) {
  const { symbol, interval, candles, profile, samples, drawings } = source
  const missing: string[] = []
  const price = source.price ?? candles.at(-1)?.close ?? null
  if (source.price === null) missing.push("Live price: none, the price is the last candle's close")
  // A candle is forming until its interval is over: a daily one, all day
  const forming = (candle: Candle) => (candle.time + intervalSeconds(interval)) * 1000 > now

  const minutes = source.orShown ? source.orMinutes : DEFAULT_RANGE
  const levelsOf = new Map(
    candleLevels(
      { ...NO_LEVEL_SWITCHES, vwap: true, openingRange: true, previousDay: true },
      { candles, interval, orMinutes: minutes },
      now,
    ).map((level) => [level.name, round4(level.price)]),
  )
  const level = (name: string) => levelsOf.get(name) ?? null
  const today = dateET(new Date(now))
  const previousClose = regularCandles(candles).findLast((one) => dateET(new Date(one.time * 1000)) < today)?.close

  const gex = alertGex({ symbol, interval }, profile, source.metric, source.latestSession, source.loaded)
  let gexLevels = null
  if (gex) {
    const { zero_gamma, majors, net_gex } = gex.profile.metrics[gex.metric]
    gexLevels = {
      metric: gex.metric,
      zero_gamma,
      major_positive: majors[0]?.positive ?? null,
      major_negative: majors[0]?.negative ?? null,
      net_gex: net_gex.total,
    }
    const age = Math.floor((now - Date.parse(gex.profile.ts)) / 60_000)
    if (age >= STALE_GEX_MINUTES) missing.push(`GEX is stale: ${age} minutes old`)
    if (gex.profile.expirations[0]?.expected_move == null) missing.push('Expected move: not available')
  } else {
    const why = interval === '1d' ? 'not on a daily chart' : profile ? "only an earlier session's" : 'not loaded'
    missing.push(`GEX: ${why}`)
  }

  let bookWalls = null
  const last = samples?.at(-1)
  const silent = last ? Math.round(now / 1000 - last.time) : null
  if (!samples || silent === null) {
    missing.push('Liquidity walls: not loaded')
  } else if (silent > STALE_BOOK_SECONDS) {
    missing.push(`Liquidity walls: stale, no book for ${silent} s`)
  } else {
    bookWalls = walls(samples, source.wallOptions)
      .filter((wall) => wall.alive)
      .map((wall) => ({
        side: sideAt(samples, wall.price),
        price: wall.price,
        size: wall.size,
        minutes: Math.floor((wall.end - wall.start) / 60),
      }))
  }

  const volumes = new Map((rvol(candles)[0] ?? []).map((point) => [point.time, round4(point.value)]))
  const newest = candles.at(-1)
  const open = newest && forming(newest) ? newest : undefined
  const closed = candles.at(open ? -2 : -1)
  const relativeVolume = {
    last_closed: (closed && volumes.get(closed.time)) ?? null,
    forming: (open && volumes.get(open.time)) ?? null,
  }
  if (relativeVolume.last_closed === null) missing.push('RVOL of the last closed candle: not available')

  const range = atr(candles)
  if (level('VWAP') === null) missing.push('VWAP: not available')
  if (level('ORH') === null) {
    const { status } = openingRange(candles, minutes, interval)
    const why =
      status.state === 'not-divisible'
        ? `doesn't fit ${interval} candles`
        : status.state === 'forming'
          ? `forming until ${status.until} ET`
          : 'not available'
    missing.push(`Opening range (${minutes}m): ${why}`)
  }
  if (previousClose === undefined) missing.push('Previous close: not available')
  if (level('PDH') === null) missing.push("Previous day's high and low: not available")
  if (range === null) missing.push('ATR: needs 15 sessions')
  if (drawings === undefined) missing.push('Drawings: not loaded')
  missing.push('Holdings: not included, so do not assume there are none')

  return {
    symbol,
    price,
    time: `${timeET(now / 1000)} ET`,
    interval,
    woken_by: 'the user asked (Analyze now)',
    candles: candles.slice(-CANDLES).map((one) => candleRow(one) + (forming(one) ? ',forming' : '')),
    gex: gexLevels,
    levels: {
      vwap: level('VWAP'),
      opening_range:
        level('ORH') === null ? null : { minutes, high: level('ORH'), low: level('ORL') },
      previous_day_high: level('PDH'),
      previous_day_low: level('PDL'),
      previous_close: previousClose ?? null,
      atr: range === null ? null : round4(range),
      expected_move: gex?.profile.expirations[0]?.expected_move ?? null,
    },
    rvol: relativeVolume,
    walls: bookWalls,
    horizontal_lines: (drawings ?? []).flatMap((one) => (one.kind === 'hline' ? [one.price] : [])),
    drawn_positions: (drawings ?? []).flatMap((one) =>
      one.kind === 'long' || one.kind === 'short'
        ? [{ kind: one.kind, entry: one.entry, stop: one.stop, target: one.target }]
        : [],
    ),
    previous_recommendations: source.previous
      .filter((card) => card.symbol === symbol)
      .slice(0, PREVIOUS)
      .map((card) => ({
        time: `${timeET(card.time / 1000)} ET`,
        price: card.price,
        action: card.action,
        entry: card.entry,
        stop: card.stop,
        target: card.target,
        invalidation: card.invalidation,
        rule: card.rule,
        confidence: card.confidence,
        why: card.why,
      })),
    missing,
  }
}

export type Briefing = ReturnType<typeof buildBriefing>

/** Why the active chart's ticker can't be analyzed at now (ms), or null if it can. */
export function analyzeRefusal({
  hasSource,
  status,
  hours,
  now,
}: {
  // Whether a chart shows it live
  hasSource: boolean
  status: ConnectionStatus | null
  hours: Hours | null
  now: number
}): string | null {
  if (!hasSource) return 'The active chart shows no live ticker'
  if (status !== 'active') return "IB isn't connected"
  return alerting(status, now, hours) ? null : 'The market is closed'
}

let cardsMade = 0

/** The cards of what was recommended of symbol at time (ms), when it was at price. */
export function cardsOf(symbol: string, price: number, time: number, recommendations: readonly Recommendation[]): Card[] {
  return recommendations.map((one) => ({ ...one, id: `${time}-${cardsMade++}`, symbol, time, price }))
}

/** The cards of now's day (ET). */
export function todaysCards(cards: readonly Card[], now: number): Card[] {
  const today = dateET(new Date(now))
  return cards.filter((card) => dateET(new Date(card.time)) === today)
}

const KEY = 'companion'

export function loadCompanionOpen(): boolean {
  const kept = prefs.get(KEY)
  return typeof kept === 'object' && kept !== null && (kept as { open?: unknown }).open === true
}

export function saveCompanionOpen(open: boolean) {
  prefs.set(KEY, { version: 1, open })
}
