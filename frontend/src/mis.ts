// What the page shows of the Market Internals Score (spec 65) in its market
// panel (spec 68): what's kept of it, the session it shows, its time axis, the
// points drawn and the reading in its header. The score itself is
// internals.ts. Pure but for loadMisPrefs and saveMisPrefs.

import {
  MIS_COMPONENTS,
  MIS_MARKETS,
  WARM_UP_SECONDS,
  perCandle,
  stateOf,
  type CandlePoint,
  type MinutePoint,
  type MisComponent,
  type MisMarket,
  type MisState,
  type ScoreSession,
} from './internals.ts'
import type { InternalsView } from './internalsFeed.ts'
import type { Interval } from './interval.ts'
import { prefs } from './prefs.ts'
import { MINUTE } from './replay.ts'
import { timeET } from './time.ts'
import type { InternalsNotice, MarketMinute } from './types.ts'

/** What's chosen of the score, and of its panel (spec 68). */
export type MisPrefs = {
  market: MisMarket
  // Whether the panel has a line for each component too
  components: boolean
  // The market panel: on the page, and there open or folded to its header
  shown: boolean
  open: boolean
  height: number
}

// The kept state's key (ADR 0013)
const KEY = 'internals'

const PANEL_HEIGHT = 150
const MIN_PANEL_HEIGHT = 90

/** A height as the panel can be: whole pixels, up to a third of the window. */
export function clampPanelHeight(height: number, windowHeight: number): number {
  return Math.max(MIN_PANEL_HEIGHT, Math.min(Math.round(height), Math.floor(windowHeight / 3)))
}

/** Whether a kept layout had the MIS on in some chart, where it was until spec 68. */
function onInSomeChart(layout: unknown): boolean {
  const { charts } = (layout && typeof layout === 'object' ? layout : {}) as Record<string, unknown>
  return Array.isArray(charts) && charts.some((chart) => chart?.mis === true)
}

/** What was kept, each field with no valid value as at first. */
export function loadMisPrefs(): MisPrefs {
  const kept = prefs.get(KEY)
  const { market, components, shown, open, height } = (
    kept && typeof kept === 'object' ? kept : {}
  ) as Record<string, unknown>
  return {
    market: MIS_MARKETS.find((each) => each === market) ?? 'NYSE',
    components: components === true,
    shown: typeof shown === 'boolean' ? shown : onInSomeChart(prefs.get('layout')),
    open: open !== false,
    // The window's share is what the panel takes of it, not what's kept
    height: typeof height === 'number' && Number.isFinite(height) ? Math.max(MIN_PANEL_HEIGHT, height) : PANEL_HEIGHT,
  }
}

export function saveMisPrefs(misPrefs: MisPrefs) {
  prefs.set(KEY, misPrefs)
}

/** The session the panel shows: a past one's date, or null for the one in progress. */
export function panelSession({ replay, chart }: { replay: string | null; chart: string | null }): string | null {
  return replay ?? chart
}

/** The panel's time axis: every minute of a session, whether it has come or not. */
export function sessionMinutes(open: number, close: number): { time: number }[] {
  const minutes: { time: number }[] = []
  for (let time = open; time < close; time += MINUTE) minutes.push({ time })
  return minutes
}

/** What each component is called. */
export const MIS_LABELS: Record<MisComponent, string> = { tick: 'TICK', add: 'ADD', vold: 'VOLD' }

// The side of zero of a number shown, flat if it's shown as zero; none with no number
export type ReadingTone = 'positive' | 'negative' | 'flat' | 'none'
type Reading = { text: string; tone: ReadingTone }

/** The score as a chart's legend says it. */
export type MisReading = {
  market: string
  state: MisState
  // The state's: flat for those that say no side
  tone: ReadingTone
  score: Reading | null
  components: (Reading & { id: MisComponent; label: string })[]
  // The TRIN as it is, of each market (`0.78 / 0.56`): no part of the score. null with nothing to read
  trin: string | null
  note: string | null
  // What the panel says in its place, or of what's missing; null with nothing to say
  notice: string | null
}

/** What the panel says, and whether there's a score with it. */
export type MisNotice = { text: string; scored: boolean }

const STATE_TONES: Partial<Record<MisState, ReadingTone>> = { BULL: 'positive', BEAR: 'negative' }

/** A score, signed, with a true minus as the rest of the page: `+64`, `−12`, `0`. */
export function formatScore(score: number): string {
  const rounded = Math.round(score)
  if (rounded === 0) return '0'
  return `${rounded > 0 ? '+' : '−'}${Math.abs(rounded)}`
}

function readingOf(score: number): Reading {
  const rounded = Math.round(score)
  return { text: formatScore(score), tone: rounded > 0 ? 'positive' : rounded < 0 ? 'negative' : 'flat' }
}

/**
 * When the last minute is no longer the market's now; with none, when the
 * first one was due: the backend sends each as it ends.
 */
function oldFrom({ open, points }: ScoreSession): number {
  const last = points.at(-1)
  return last ? last.time + 2 * MINUTE : open + MINUTE
}

/** What the legend says before a session loads and can't: it's asked for again by itself. */
export const MIS_NOT_LOADED = 'Internals not loaded: trying again'

const CAUSES: Record<InternalsNotice, string> = {
  subscription: 'market data subscription',
  other_session: 'market data in use by another session',
  disconnected: 'TWS or Gateway disconnected',
  history: "trying IB's history again",
  silent: 'IB is not sending them',
}

/** What a minute has of the market, or of each of both. */
function exchangesOf({ raw }: MinutePoint, market: MisMarket): MarketMinute[] {
  return market === 'Both' ? [raw.NYSE, raw.NASDAQ] : [raw[market]]
}

/** Whether a minute has none of some internal of the market's, or of either of both. */
function lacksSome(point: MinutePoint, market: MisMarket): boolean {
  return exchangesOf(point, market).some((exchange) => Object.values(exchange).some((value) => value === null))
}

/** Whether a minute has nothing at all of the market, nor of either of both. */
function lacksAll(point: MinutePoint, market: MisMarket): boolean {
  return exchangesOf(point, market).every((exchange) => Object.values(exchange).every((value) => value === null))
}

/** The internals IB sends nothing of, as the minute shows them: "IB is not sending ADD or VOLD". */
function notSent(point: MinutePoint, market: MisMarket): string {
  const lacks = (...fields: (keyof MarketMinute)[]) =>
    exchangesOf(point, market).some((exchange) => fields.some((field) => exchange[field] === null))
  const names = [
    ...(lacks('trin') ? ['TRIN'] : []),
    ...(lacks('adv', 'dec') ? ['ADD'] : []),
    ...(lacks('up_vol', 'down_vol') ? ['VOLD'] : []),
  ]
  const last = names.pop()
  return `IB is not sending ${names.length ? `${names.join(', ')} or ${last}` : (last ?? CAUSES.silent)}`
}

/** What the panel says at now: point is the one the legend reads, with a score or none. */
function noticeOf({ session, notice, at }: InternalsView, point: MinutePoint | undefined, now: number): string | null {
  const { open, market } = session
  if (point && point.score !== null) {
    // Once closed, the day is whole without the backend
    if (notice === null || notice === 'no_backend') return null
    // What IB refuses may be of the other market; gone, or with no history, it left minutes before this one out
    if (notice === 'silent') return lacksSome(point, market) ? `Some internals missing: ${notSent(point, market)}` : null
    const before = notice === 'disconnected' || notice === 'history'
    return before || lacksSome(point, market) ? `Some internals missing: ${CAUSES[notice]}` : null
  }
  if (point && !lacksAll(point, market)) {
    // Live, they take a moment to come after the open
    if (at === undefined && now < open + MINUTE) return null
    if (notice === 'silent') return `No score: ${notSent(point, market)}`
    // They're recorded as they come, so a past session's are not IB's to refuse, nor has it a history of them
    const refused = at === undefined && (notice === 'subscription' || notice === 'other_session')
    return `No score without ADD and VOLD${refused ? `: ${CAUSES[notice]}` : ''}`
  }
  if (notice === 'no_backend') return 'No internals: the backend is down'
  if (notice !== null) return `No internals from IB: ${CAUSES[notice]}`
  if (now < open) return 'Market closed'
  // The first ones take a moment to come
  return now < open + MINUTE ? null : 'No internals from IB'
}

/**
 * What the legend and the panel say at now, in Unix seconds: in the session,
 * of its last minute; else, of the last one with a score, or the last one if
 * none has. Of a session not followed live, of the minute it stands at,
 * whatever the time now.
 */
export function misReading(view: InternalsView, now: number): MisReading {
  const { session, recordedFrom, notice, at } = view
  // With nothing connected, or no minute since, the last one isn't the market's now
  const current = notice !== 'disconnected' && notice !== 'no_backend' && now < oldFrom(session)
  const last =
    at !== undefined
      ? session.points.findLast(({ time }) => time === at)
      : current
        ? session.points.at(-1)
        : undefined
  const state = stateOf(last?.score ?? null, at ?? now, session)
  const point = state === 'CLOSED' ? (session.points.findLast(({ score }) => score !== null) ?? session.points.at(-1)) : last
  const components = MIS_COMPONENTS.map((id) => {
    const value = point?.components[id] ?? null
    return { id, label: MIS_LABELS[id], ...(value === null ? { text: 'n/a', tone: 'none' as const } : readingOf(100 * value)) }
  })
  // Before the open, there's nothing to read
  const nothing = state === 'CLOSED' && !point
  const trins = point ? exchangesOf(point, session.market).map(({ trin }) => trin) : [null]
  return {
    market: session.market === 'Both' ? 'NYSE+NASDAQ' : session.market,
    state,
    tone: STATE_TONES[state] ?? 'flat',
    score: point && point.score !== null ? readingOf(point.score) : null,
    components: nothing ? [] : components,
    trin: nothing ? null : trins.map((trin) => trin?.toFixed(2) ?? 'n/a').join(' / '),
    note: recordedFrom !== null && recordedFrom > session.open ? `ADD/VOLD since ${timeET(recordedFrom)}` : null,
    notice: noticeOf(view, point, at ?? now),
  }
}

/** When what's read next changes by the clock alone, in Unix seconds; null once it won't. */
export function nextChange(session: ScoreSession, now: number): number | null {
  const { open, close } = session
  const changes = [open, open + WARM_UP_SECONDS, oldFrom(session), close].filter((time) => time > now && time <= close)
  return changes.length > 0 ? Math.min(...changes) : null
}

/**
 * The points a chart draws at an interval: every one (anew), or just those
 * that go after or over the last one drawn. from is the first minute that
 * changed, null for the whole session; drawn, the time of the last point on
 * the chart, null with none. A point with no candle of its own is left out,
 * for it would add a bar to the time axis: it can come before its candle, and
 * is drawn after a later minute.
 */
export function drawOn(
  session: ScoreSession,
  interval: Interval,
  candles: readonly { time: number }[],
  { drawn, from }: { drawn: number | null; from: number | null },
): { anew: boolean; points: CandlePoint[] } {
  if (drawn !== null && from !== null) {
    const points = perCandle(session, interval, Math.min(drawn, from))
    if (points.length === 0 || points[0].time >= drawn) return { anew: false, points: onCandles(points, candles) }
  }
  return { anew: true, points: onCandles(perCandle(session, interval), candles) }
}

/** The points at the time of one of the candles, both in time order: looked for from the last, where a minute's are. */
function onCandles(points: CandlePoint[], candles: readonly { time: number }[]): CandlePoint[] {
  const placed: CandlePoint[] = []
  let candle = candles.length - 1
  for (let i = points.length - 1; i >= 0; i--) {
    while (candle >= 0 && candles[candle].time > points[i].time) candle--
    if (candles[candle]?.time === points[i].time) placed.push(points[i])
  }
  return placed.reverse()
}
