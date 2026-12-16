// The Market Internals Score (spec 65): one number from −100 to +100 out of
// a market's TICK, ADD and VOLD. The TRIN is none of it: it says whether the
// volume goes with the stocks, not which side the market is on (on a day with
// most stocks down it can well be bullish). From the minutes the backend gives to
// what the charts draw, pure. Not an Indicator of indicators.ts: it's the
// market's, not worked out from a ticker's candles, and a price tick never
// gets here. Times are Unix seconds.

import type { Interval } from './interval.ts'
import { alignedStart } from './time.ts'
import type { InternalMinute, Internals, MarketMinute } from './types.ts'

/** The markets the score can be of: Both averages each component of the two. */
export const MIS_MARKETS = ['NYSE', 'NASDAQ', 'Both'] as const
export type MisMarket = (typeof MIS_MARKETS)[number]

/** The components, in the order they're shown. */
export const MIS_COMPONENTS = ['tick', 'add', 'vold'] as const
export type MisComponent = (typeof MIS_COMPONENTS)[number]

/** Each from −1 to +1; null with no value. */
export type Components = Record<MisComponent, number | null>

type Exchange = Exclude<MisMarket, 'Both'>

// The averages as a minute leaves them, which the next one goes on from; null until there's a value
type Averages = Record<Exchange, number | null> & { signal: number | null }

/** What the score was at the end of a minute, or is so far in the one in progress. */
export type MinutePoint = {
  time: number
  components: Components
  score: number | null
  signal: number | null
  averages: Averages
  // What it's worked out from
  raw: InternalMinute
}

/** A regular session's score, minute by minute, from open up to close. */
export type ScoreSession = {
  market: MisMarket
  open: number
  close: number
  points: readonly MinutePoint[]
}

/**
 * A bar of the histogram: over zero or under it, and going on (up, down) or
 * back (fading-up, fading-down); warm in the first minutes, too few trades
 * to go by.
 */
export type Tone = 'up' | 'fading-up' | 'down' | 'fading-down' | 'warm'

/** What a candle shows: its last minute's point, minute when that one starts. */
export type CandlePoint = {
  time: number
  minute: number
  components: Components
  score: number | null
  signal: number | null
  // null with no score
  tone: Tone | null
}

export type MisState = 'BULL' | 'BEAR' | 'NEUTRAL' | 'WARM-UP' | 'CLOSED' | 'NO DATA'

/** The scores the panel marks: a trend day's, either side of zero, and a mixed market's band. */
export const MIS_THRESHOLD = 60
export const MIS_NEUTRAL = 20

/** How long after the open the score is warming up. */
export const WARM_UP_SECONDS = 5 * 60

// How many minutes the TICK and the signal average
const TICK_MINUTES = 5
const SIGNAL_MINUTES = 9

// What takes each component to ±1
const TICK_CAP: Record<Exchange, number> = { NYSE: 1000, NASDAQ: 1500 }
const ADD_CAP = 0.5 // 75/25
const VOLD_CAP = 0.6 // 80/20
const WEIGHTS: Record<MisComponent, number> = { tick: 1, add: 1, vold: 1 }

/** value over its cap, kept within ±1 */
function capped(value: number | null, cap: number): number | null {
  return value === null ? null : Math.max(-1, Math.min(1, value / cap))
}

/** How far up outweighs down, of the two together; null with neither */
function ratio(up: number | null, down: number | null): number | null {
  return up !== null && down !== null && up + down > 0 ? (up - down) / (up + down) : null
}

/** An exponential average with one more value: the first is its start, and none leaves it as it was */
function averaged(average: number | null, value: number | null, length: number): number | null {
  if (average === null || value === null) return value ?? average
  return average + (2 / (length + 1)) * (value - average)
}

/** A market's components in a minute, tickAverage its TICK's average with that minute in it */
function exchangeComponents(exchange: Exchange, minute: MarketMinute, tickAverage: number | null): Components {
  const { tick, adv, dec, up_vol, down_vol } = minute
  return {
    tick: tick === null ? null : capped(tickAverage, TICK_CAP[exchange]),
    add: capped(ratio(adv, dec), ADD_CAP),
    vold: capped(ratio(up_vol, down_vol), VOLD_CAP),
  }
}

function mean(a: number | null, b: number | null): number | null {
  if (a === null || b === null) return a ?? b
  return (a + b) / 2
}

function componentsOf(market: MisMarket, minute: InternalMinute, ticks: Record<Exchange, number | null>): Components {
  if (market !== 'Both') return exchangeComponents(market, minute[market], ticks[market])
  const nyse = exchangeComponents('NYSE', minute.NYSE, ticks.NYSE)
  const nasdaq = exchangeComponents('NASDAQ', minute.NASDAQ, ticks.NASDAQ)
  return {
    tick: mean(nyse.tick, nasdaq.tick),
    add: mean(nyse.add, nasdaq.add),
    vold: mean(nyse.vold, nasdaq.vold),
  }
}

/**
 * The weighted mean of the components that have a value, over 100; null
 * without the ADD and the VOLD: the TICK alone says nothing of the day.
 */
function scoreOf(components: Components): number | null {
  if (components.add === null && components.vold === null) return null
  let sum = 0
  let weights = 0
  for (const id of MIS_COMPONENTS) {
    const value = components[id]
    if (value === null) continue
    sum += WEIGHTS[id] * value
    weights += WEIGHTS[id]
  }
  return (100 * sum) / weights
}

/** A minute's point, from what the one before it left (none: the session's first) */
function pointOf(market: MisMarket, minute: InternalMinute, before: MinutePoint | undefined): MinutePoint {
  const ticks = {
    NYSE: averaged(before?.averages.NYSE ?? null, minute.NYSE.tick, TICK_MINUTES),
    NASDAQ: averaged(before?.averages.NASDAQ ?? null, minute.NASDAQ.tick, TICK_MINUTES),
  }
  const components = componentsOf(market, minute, ticks)
  const score = scoreOf(components)
  const signal = averaged(before?.averages.signal ?? null, score, SIGNAL_MINUTES)
  return {
    time: minute.time,
    components,
    score,
    signal: score === null ? null : signal,
    averages: { ...ticks, signal },
    raw: minute,
  }
}

/** The score of a session as the backend gives it, of one market or of both. */
export function scoreSession(
  { open, close, minutes }: Pick<Internals, 'open' | 'close' | 'minutes'>,
  market: MisMarket,
): ScoreSession {
  const points: MinutePoint[] = []
  for (const minute of minutes) {
    if (minute.time >= open && minute.time < close) points.push(pointOf(market, minute, points.at(-1)))
  }
  return { market, open, close, points }
}

/**
 * The session with a minute heard live, in progress or closed: a new one is
 * added, and one it has takes its place. Only that minute is worked out, and
 * those after it if it's not the last.
 */
export function withMinute(session: ScoreSession, minute: InternalMinute): ScoreSession {
  const { market, open, close, points } = session
  if (minute.time < open || minute.time >= close) return session
  let from = points.length
  while (from > 0 && points[from - 1].time >= minute.time) from--
  const later = points.slice(points[from]?.time === minute.time ? from + 1 : from)
  const next = points.slice(0, from)
  for (const each of [minute, ...later.map((point) => point.raw)]) next.push(pointOf(market, each, next.at(-1)))
  return { ...session, points: next }
}

function toneOf(score: number, previous: number, warm: boolean): Tone {
  if (warm) return 'warm'
  const rising = score >= previous
  if (score >= 0) return rising ? 'up' : 'fading-up'
  return rising ? 'fading-down' : 'down'
}

/** The index of the last point before end with a score, -1 with none */
function lastScored(points: readonly MinutePoint[], end: number): number {
  let index = end - 1
  while (index >= 0 && points[index].score === null) index--
  return index
}

/**
 * The points of a chart's candles at an interval, each at its candle's time:
 * IB's, by the clock and the session's first at its open (candleEnd). Of a
 * candle's minutes the last with a score counts, the one in progress too.
 * Only those from the candle that from falls in on, if given: all a chart
 * needs after a minute. None on 1d.
 */
export function perCandle(session: ScoreSession, interval: Interval, from = session.open): CandlePoint[] {
  if (interval === '1d') return []
  const { open, points } = session
  const startOf = (time: number) => Math.max(open, alignedStart(time, interval))
  const first = startOf(from)
  const out: CandlePoint[] = []
  // Back from the last: end is the index after a candle's last minute
  let end = points.length
  while (end > 0 && points[end - 1].time >= first) {
    const time = startOf(points[end - 1].time)
    let start = end - 1
    while (start > 0 && points[start - 1].time >= time) start--
    const scored = lastScored(points, end)
    const { time: minute, components, score, signal } = points[scored >= start ? scored : end - 1]
    // The candle before shows the last score before this one's minutes. With none, zero
    const previous = points[lastScored(points, start)]?.score ?? 0
    const tone = score === null ? null : toneOf(score, previous, minute - open < WARM_UP_SECONDS)
    out.push({ time, minute, components, score, signal, tone })
    end = start
  }
  return out.reverse()
}

/** What a score says at an instant, now or that of the minute shown, in a session's bounds. */
export function stateOf(
  score: number | null,
  at: number,
  { open, close }: Pick<ScoreSession, 'open' | 'close'>,
): MisState {
  if (at < open || at >= close) return 'CLOSED'
  if (at - open < WARM_UP_SECONDS) return 'WARM-UP'
  if (score === null) return 'NO DATA'
  if (Math.abs(score) <= MIS_NEUTRAL) return 'NEUTRAL'
  return score > 0 ? 'BULL' : 'BEAR'
}
