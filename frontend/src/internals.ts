// The market internals (spec 43): the NYSE's TICK, TRIN, ADD and VOLD, drawn as lanes in a pane
// under the candles of any ticker. They come from IB through the backend,
// not from the candles; this is their model, pure. A lane is one internal's
// line, so each later internal is one more entry of
// INTERNAL_IDS and of the indicators with an `internal`, not new code here.

import type { Notice, Segment } from './indicators.ts'
import { intervalSeconds, type Interval } from './interval.ts'
import { dateET, minuteET } from './time.ts'
import type { Candle } from './types.ts'

// Each internal the backend serves, as its id on the wire; the order is the lanes' top to bottom
export type InternalId = 'tick' | 'trin' | 'add' | 'vold'
export const INTERNAL_IDS: readonly InternalId[] = ['tick', 'trin', 'add', 'vold']

// How a lane is drawn: as a line of the closes, or as candles (open, high, low, close)
export const INTERNAL_STYLES = ['line', 'candles'] as const
export type InternalStyle = (typeof INTERNAL_STYLES)[number]
export type InternalStyles = Readonly<Record<InternalId, InternalStyle>>
export const DEFAULT_INTERNAL_STYLES: InternalStyles = Object.fromEntries(
  INTERNAL_IDS.map((id) => [id, 'line']),
) as InternalStyles

/** The style each internal has in a kept value; a line for each it doesn't name validly. */
export function internalStylesOf(value: unknown): InternalStyles {
  const named = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
  return Object.fromEntries(
    INTERNAL_IDS.map((id) => [id, named[id] === 'candles' ? 'candles' : 'line']),
  ) as InternalStyles
}

// The value of an internal at an instant: a bar's close timed by its start, or a live tick. A bar
// also has its open, high and low (a sample or a tick is flat at its value)
export type InternalPoint = { time: number; value: number; open?: number; high?: number; low?: number }

// What a chart has heard of the internals: each one's history, and its latest live value
export type InternalsFeed = {
  history: Partial<Record<InternalId, readonly InternalPoint[]>>
  live: Partial<Record<InternalId, InternalPoint>>
  // Why an internal has nothing from IB, where IB said so (spec 43, ticket 07)
  problems?: Partial<Record<InternalId, InternalProblem>>
}
// What went wrong getting an internal: the account has no subscription for the index, IB left the request
// unanswered, or IB couldn't be reached
export type InternalProblem = 'permission' | 'unanswered' | 'unavailable'

/** The problem a failed history request says: the backend's 403 is a missing subscription, its "didn't answer" a silent IB. */
export function problemOfError(status: number, message: string): InternalProblem {
  if (status === 403) return 'permission'
  return /didn.t answer/i.test(message) ? 'unanswered' : 'unavailable'
}

const PROBLEM_NOTICES: Record<InternalProblem, string> = {
  permission: 'no market data permission',
  unanswered: 'IB did not answer',
  unavailable: 'IB unavailable',
}

/** What a lane says in place of its line for a problem. */
export function problemNotice(problem: InternalProblem): Notice {
  return { text: PROBLEM_NOTICES[problem], disables: false }
}

export const NO_INTERNALS: InternalsFeed = { history: {}, live: {} }

const OPEN_MINUTE = 9 * 60 + 30
const CLOSE_MINUTE = 16 * 60

/** Whether a chart offers the internals: any ticker's (they are the market's), not an option contract's. */
export function internalsOffered(symbol: string | null, inContract: boolean): boolean {
  return !inContract && symbol !== null && symbol.trim() !== ''
}

/** Why an internal's switch is disabled at this interval, or null if it isn't. */
export function internalNotice(symbol: string | null, interval: Interval): Notice | null {
  if (!internalsOffered(symbol, false)) return { text: 'no ticker', disables: true }
  return interval === '1d' ? { text: 'not on 1d', disables: true } : null
}

/** The start of the candle (a grid from 09:30 ET, as the backend's) an instant falls in, in seconds. */
export function candleStartOf(time: number, step: number): number {
  const into = (minuteET(time) - OPEN_MINUTE) * 60 + (((time % 60) + 60) % 60)
  return time - (((into % step) + step) % step)
}

/**
 * The live candle after a tick: the first tick of a candle is its open, high,
 * low and close; later ones keep the open and widen the high and low, the
 * latest value being the close. `step` is the interval's seconds.
 */
export function mergeLive(prev: InternalPoint | undefined, tick: InternalPoint, step: number): InternalPoint {
  if (!prev || candleStartOf(prev.time, step) !== candleStartOf(tick.time, step)) {
    return { time: tick.time, value: tick.value, open: tick.value, high: tick.value, low: tick.value }
  }
  return {
    time: tick.time,
    value: tick.value,
    open: prev.open ?? prev.value,
    high: Math.max(prev.high ?? prev.value, tick.value),
    low: Math.min(prev.low ?? prev.value, tick.value),
  }
}

/**
 * The stretches of an internal's line over these candles: one point per
 * candle, the value of the history bar that starts with it or, for samples
 * taken inside it (ADD, recorded by the backend), the last of them, with the
 * candle's open (the first's), high and low (the extremes) and close (the
 * value). The live value joins the last candle's point while it falls in it
 * (made if history hasn't reached it). Only the regular session's candles have points, and a candle
 * without one, or one left out of the session, ends the stretch: a gap, never
 * an interpolation.
 */
export function laneSegments(
  candles: readonly Candle[],
  interval: Interval,
  history: readonly InternalPoint[] | undefined,
  live: InternalPoint | undefined,
): Segment[] {
  if (interval === '1d' || candles.length === 0) return []
  const step = intervalSeconds(interval)
  const last = candles[candles.length - 1]
  const points = [...(history ?? [])].sort((a, b) => a.time - b.time)
  if (live && live.time >= last.time && live.time < last.time + step) points.push(live)
  // Each candle's value is the last point inside it: a bar's own, or the latest sample taken
  const byTime = new Map<number, Required<InternalPoint>>()
  let index = 0
  for (const point of points) {
    while (index < candles.length - 1 && candles[index + 1].time <= point.time) index++
    const start = candles[index].time
    if (point.time >= start && point.time < start + step) {
      const before = byTime.get(start)
      const high = Math.max(point.high ?? point.value, point.value)
      const low = Math.min(point.low ?? point.value, point.value)
      byTime.set(start, {
        time: start,
        value: point.value,
        open: before ? before.open : (point.open ?? point.value),
        high: before ? Math.max(before.high, high) : high,
        low: before ? Math.min(before.low, low) : low,
      })
    }
  }
  const segments: Segment[] = []
  let current: Segment = []
  let day = ''
  for (const { time } of candles) {
    // A new session starts a new stretch
    const today = dateET(new Date(time * 1000))
    if (today !== day && current.length > 0) {
      segments.push(current)
      current = []
    }
    day = today
    const minute = minuteET(time)
    const bar = minute >= OPEN_MINUTE && minute < CLOSE_MINUTE ? byTime.get(time) : undefined
    if (bar === undefined) {
      if (current.length > 0) segments.push(current)
      current = []
    } else {
      current.push(bar)
    }
  }
  if (current.length > 0) segments.push(current)
  return segments
}

/** The internals that have a lane: those on, in lane order (top to bottom), whatever order they were turned on. */
export function lanesOf(on: Partial<Record<InternalId, boolean>>): InternalId[] {
  return INTERNAL_IDS.filter((id) => on[id])
}

// The reference lines of each lane: its own, and which are faint
export type LaneLevel = { price: number; faint: boolean }
const ADD_LEVELS: readonly LaneLevel[] = [{ price: 0, faint: false }]
const TRIN_LEVELS: readonly LaneLevel[] = [
  { price: 1, faint: false },
  { price: 0.5, faint: true },
  { price: 2, faint: true },
]

/** The reference lines drawn across an internal's lane: TICK's 0 and its extremes, TRIN's 1 and faint 0.5 and 2. */
export function laneLevels(id: InternalId): readonly LaneLevel[] {
  if (id === 'add' || id === 'vold') return ADD_LEVELS
  return id === 'trin' ? TRIN_LEVELS : TICK_LEVELS.map((price) => ({ price, faint: price !== 0 }))
}

/** A volume difference in millions, signed: +85M, -1,250M; under 10M one decimal (+3.4M), 0 when it rounds to nothing. */
function formatMillions(value: number): string {
  const millions = value / 1e6
  const text = Math.abs(millions) < 10 ? Math.abs(millions).toFixed(1) : Math.round(Math.abs(millions)).toLocaleString('en-US')
  if (Number(text.replace(/,/g, '')) === 0) return '0'
  return `${millions < 0 ? '-' : '+'}${text}M`
}

/** An internal's value as its lane's axis (and any reading of it) shows it: TICK and ADD whole numbers, TRIN two decimals, VOLD in millions. */
export function formatInternal(id: InternalId, value: number): string {
  if (id === 'vold') return formatMillions(value)
  return id === 'trin' ? value.toFixed(2) : Math.round(value).toString()
}

/** Which side TRIN's volume backs: under 1 the buyers, over 1 the sellers. */
export function trinSide(value: number): 'buyers' | 'sellers' | 'even' {
  return value < 1 ? 'buyers' : value > 1 ? 'sellers' : 'even'
}

/** How many sessions (ET dates) the candles span: what to ask the history for. */
export function sessionCount(candles: readonly Candle[]): number {
  return new Set(candles.map(({ time }) => dateET(new Date(time * 1000)))).size
}

/** One chart's part in what the socket watches. */
export type InternalsChart = {
  symbol: string
  interval: Interval
  // The session viewed, null for the live one
  session: string | null
  on: Partial<Record<InternalId, boolean>>
}

/**
 * What the backend is asked to stream live: the internals on in the live
 * charts that offer them (a past session or the daily interval has no live
 * value). None if there are none. The value is the NYSE's whatever the
 * ticker, so the first such chart's names it.
 */
export function internalsWatchOf(
  charts: readonly InternalsChart[],
): { symbol: string; ids: InternalId[] } | null {
  const live = charts.filter(
    ({ symbol, interval, session }) =>
      session === null && interval !== '1d' && internalsOffered(symbol, false),
  )
  const ids = INTERNAL_IDS.filter((id) => live.some(({ on }) => on[id]))
  if (ids.length === 0) return null
  return { symbol: live.find(({ on }) => ids.some((id) => on[id]))!.symbol.trim().toUpperCase(), ids }
}

// The levels the TICK lane draws faint lines at: the extremes and the zero line
export const TICK_EXTREME = 600
export const TICK_LEVELS: readonly number[] = [TICK_EXTREME, 0, -TICK_EXTREME]

export type TickBand = 'high' | 'up' | 'down' | 'low'

// Each band's color token (a CSS variable of every theme, apart from the GEX levels' and the other indicators')
export const TICK_BANDS: Record<TickBand, { color: string }> = {
  high: { color: '--indicator-tick-high' },
  up: { color: '--indicator-tick-up' },
  down: { color: '--indicator-tick-down' },
  low: { color: '--indicator-tick-low' },
}

/**
 * The band a TICK value is in: past +600, 0 to +600, -600 to 0 (0 is in the
 * upper one), or past -600; the limits themselves are in the middle bands.
 * None for a missing value.
 */
export function tickBand(value: number | undefined): TickBand | null {
  if (value === undefined || Number.isNaN(value)) return null
  if (value > TICK_EXTREME) return 'high'
  if (value >= 0) return 'up'
  return value >= -TICK_EXTREME ? 'down' : 'low'
}

// An internal's name in the summary, as its lane's title
const SUMMARY_LABELS: Record<InternalId, string> = { tick: 'TICK', trin: 'TRIN', add: 'ADD', vold: 'VOLD' }

export type SummaryItem = { id: InternalId; label: string; text: string; color: string }

const MUTED = '--text-muted'

function signColor(value: number): string {
  return value > 0 ? '--positive' : value < 0 ? '--negative' : MUTED
}

/** A value as the header reads it: TICK and ADD signed with thousands separators (+1,203), TRIN and VOLD as their lane. */
function summaryText(id: InternalId, value: number): string {
  if (id !== 'tick' && id !== 'add') return formatInternal(id, value)
  const whole = Math.round(value)
  return `${whole > 0 ? '+' : whole < 0 ? '-' : ''}${Math.abs(whole).toLocaleString('en-US')}`
}

/** The color token of an internal's value: TICK's band, TRIN's side (under 1 the buyers), the sign for ADD and VOLD. */
function summaryColor(id: InternalId, value: number): string {
  if (id === 'tick') return TICK_BANDS[tickBand(value)!].color
  if (id === 'trin') return value < 1 ? '--positive' : value > 1 ? '--negative' : MUTED
  return signColor(value)
}

/**
 * What the chart's header reads of the internals on (`TICK +412  TRIN 0.82`):
 * each in lane order, its live value formatted as its lane, colored. A dash
 * when there is no value, or when it isn't of the regular session now (taken
 * another day, or now outside 09:30-16:00 ET), never a stale number.
 * `now` is in seconds.
 */
export function summaryItems(
  on: Partial<Record<InternalId, boolean>>,
  live: Partial<Record<InternalId, InternalPoint | undefined>>,
  now: number,
): SummaryItem[] {
  const minute = minuteET(now)
  const inSession = minute >= OPEN_MINUTE && minute < CLOSE_MINUTE
  const today = dateET(new Date(now * 1000))
  return lanesOf(on).map((id) => {
    const point = live[id]
    const fresh = inSession && point !== undefined && dateET(new Date(point.time * 1000)) === today
    return {
      id,
      label: SUMMARY_LABELS[id],
      text: fresh ? summaryText(id, point.value) : '—',
      color: fresh ? summaryColor(id, point.value) : MUTED,
    }
  })
}

/** The Indicators menu's summary, plus the internals summary when it is on. */
export function summaryWithInternals(summary: string, summaryOn: boolean): string {
  if (!summaryOn) return summary
  return summary === 'none' ? 'Internals summary' : `${summary} · Internals summary`
}
