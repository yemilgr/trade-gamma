// What the page shows of the Market Internals Score (spec 65): its part of
// the Indicators menu, which charts draw it, the points each one does and the
// reading in its legend. The score itself is internals.ts. Pure but for
// loadMisPrefs and saveMisPrefs.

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
import { timeET } from './time.ts'

/** What's chosen of the score once for every chart; whether each one shows it is in its ChartConfig. */
export type MisPrefs = {
  market: MisMarket
  // Whether the panel has a line for each component too
  components: boolean
}

// The kept state's key (ADR 0013)
const KEY = 'internals'

/** What was kept, each field with no valid value as at first. */
export function loadMisPrefs(): MisPrefs {
  const kept = prefs.get(KEY)
  const { market, components } = (kept && typeof kept === 'object' ? kept : {}) as Record<string, unknown>
  return { market: MIS_MARKETS.find((each) => each === market) ?? 'NYSE', components: components === true }
}

export function saveMisPrefs(misPrefs: MisPrefs) {
  prefs.set(KEY, misPrefs)
}

/** What each component is called. */
export const MIS_LABELS: Record<MisComponent, string> = { tick: 'TICK', add: 'ADD', vold: 'VOLD', trin: 'TRIN' }

/** Whether a chart draws it, of the session it shows: until then it costs nothing, not even being asked for. */
export function misShown(chart: {
  on: boolean
  contract: boolean
  // With no ticker yet
  empty: boolean
  interval: Interval
  // The overlays are hidden
  hidden: boolean
}): boolean {
  return chart.on && !chart.contract && !chart.empty && chart.interval !== '1d' && !chart.hidden
}

/** The menu's switch and what's under it, of a chart; null where it isn't offered. */
export function misMenu({ on, contract, interval }: { on: boolean; contract: boolean; interval: Interval }) {
  if (contract) return null
  const disabled = interval === '1d'
  return { disabled, note: disabled ? 'not on 1d' : null, optionsDisabled: disabled || !on }
}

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
  note: string | null
}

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
 * What the legend says at now, in Unix seconds: in the session, of its last
 * minute; else, of the last one with a score. Of a session not followed live,
 * of the minute it stands at, whatever the time now.
 */
export function misReading({ session, recordedFrom, at }: InternalsView, now: number): MisReading {
  const last = at === undefined ? session.points.at(-1) : session.points.findLast(({ time }) => time === at)
  const state = stateOf(last?.score ?? null, at ?? now, session)
  const point: MinutePoint | undefined =
    state === 'CLOSED' ? session.points.findLast(({ score }) => score !== null) : last
  const components = MIS_COMPONENTS.map((id) => {
    const value = point?.components[id] ?? null
    return { id, label: MIS_LABELS[id], ...(value === null ? { text: 'n/a', tone: 'none' as const } : readingOf(100 * value)) }
  })
  return {
    market: session.market === 'Both' ? 'NYSE+NASDAQ' : session.market,
    state,
    tone: STATE_TONES[state] ?? 'flat',
    score: point && point.score !== null ? readingOf(point.score) : null,
    components: state === 'CLOSED' && !point ? [] : components,
    note: recordedFrom !== null && recordedFrom > session.open ? `ADD/VOLD since ${timeET(recordedFrom)}` : null,
  }
}

/** When the state next changes by the clock alone, in Unix seconds; null once it won't. */
export function nextChange({ open, close }: Pick<ScoreSession, 'open' | 'close'>, now: number): number | null {
  return [open, open + WARM_UP_SECONDS, close].find((time) => time > now) ?? null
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
