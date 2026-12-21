// The test bench's model (spec 70, step 1): the detectors run over a recorded
// session, each setup they confirm managed by the playbook's S1-S4, and the
// figures per rule. Pure; scripts/bench.ts brings the data and keeps the
// results. Times are Unix seconds.

import { closedAcross, confirmationCandles, detect, gathered, liveWalls, S4_MINUTE, type DetectorParams, type Direction, type Invalidation, type Signal } from './detectors.ts'
import { atr } from './indicators.ts'
import { WALL_OPTIONS } from './liquidity.ts'
import { regularCandles } from './premarket.ts'
import { snapshotAt, type SnapshotAt } from './replay.ts'
import { detectorContext } from './setupPanel.ts'
import { candleSession, clockOf, minuteET } from './time.ts'
import type { BookSample, Candle } from './types.ts'

/** The source chart the bench reads: a 1m one confirms on 2-minute candles, as a 2m one does. */
export type ChartInterval = '1m' | '2m' | '5m'

/** What of a signal is traded. */
export type Trade = {
  direction: Direction
  time: number
  entry: number
  stop: number
  target: number | null
  invalidation: Invalidation
}

export type Ended = 'target' | 'stop' | 'break-even' | 'S3' | 'S4'

/** How a trade went, in R: the distance from the entry to the stop. */
export type Outcome = {
  r: number
  // The most it went for and against while open
  mfe: number
  mae: number
  // The target or the first stop: what the price reached first, however it was managed
  first: 'target' | 'stop' | null
  ended: Ended
  exitTime: number
}

export type After = {
  // The session's candles of the regular hours: the bench's are of 1 minute,
  // the live ones of the source chart's interval, their length in seconds
  minutes: readonly Candle[]
  length?: number
  // Its confirmation candles, with when each ends and its VWAP
  confirmations: readonly { end: number; close: number; vwap: number | null }[]
  // S4: nothing is held from this minute of the day (ET) on
  exitMinute: number
}

const round2 = (value: number) => Math.round(value * 100) / 100 || 0

/**
 * The trade over the minutes after its entry: half off at 1R or at the target
 * if it is closer (S1), then the stop at the entry (S2), out on the
 * confirmation candle that invalidates it (S3) and at the hour (S4). A candle
 * that reaches the stop and a level is read as stopped, the order inside it
 * being unknown. null with no minute left to hold it.
 */
export function simulate(trade: Trade, { minutes, length = 60, confirmations, exitMinute }: After): Outcome | null {
  const { entry, target, invalidation } = trade
  const left = minutes.filter((candle) => candle.time >= trade.time && minuteET(candle.time) < exitMinute)
  if (!left.length) return null
  const sign = trade.direction === 'long' ? 1 : -1
  const risk = Math.abs(entry - trade.stop)
  // Everything below is in R from the entry, so a short reads like a long
  const inR = (price: number) => ((price - entry) * sign) / risk
  const goal = target === null ? null : inR(target)
  const halfAt = goal === null ? 1 : Math.min(1, goal)

  let stop = -1
  let banked: number | null = null
  let mfe = 0
  let mae = 0
  let first: Outcome['first'] = null
  let next = confirmations.findIndex((candle) => candle.end > trade.time)
  if (next < 0) next = confirmations.length

  const closed = (price: number, ended: Ended, exitTime: number): Outcome => ({
    r: round2(banked === null ? price : (banked + price) / 2),
    mfe: round2(mfe),
    mae: round2(mae),
    first: first ?? firstTouch(),
    ended,
    exitTime,
  })
  // Where the price went on to, however the trade had ended
  const firstTouch = (): Outcome['first'] => {
    for (const candle of left) {
      const [worst, best] = sign === 1 ? [candle.low, candle.high] : [candle.high, candle.low]
      if (inR(worst) <= -1) return 'stop'
      if (goal !== null && inR(best) >= goal) return 'target'
    }
    return null
  }

  for (const candle of left) {
    const open = inR(candle.open)
    const [worst, best] = sign === 1 ? [inR(candle.low), inR(candle.high)] : [inR(candle.high), inR(candle.low)]
    const end = candle.time + length
    if (worst <= stop) {
      const fill = Math.min(open, stop)
      mae = Math.max(mae, -fill)
      return closed(fill, banked === null ? 'stop' : 'break-even', end)
    }
    mae = Math.max(mae, -worst)
    mfe = Math.max(mfe, goal === null ? best : Math.min(best, goal))
    if (banked === null && best >= halfAt) {
      banked = halfAt
      stop = 0
    }
    if (goal !== null && best >= goal) {
      first ??= 'target'
      return closed(goal, 'target', end)
    }
    for (; next < confirmations.length && confirmations[next].end <= end; next++) {
      const bar = confirmations[next]
      if (closedAcross(invalidation, bar)) return closed(inR(bar.close), 'S3', bar.end)
    }
  }
  const last = left.at(-1)!
  return closed(inR(last.close), 'S4', last.time + 60)
}

// The opening range the playbook takes where the chart shows none
export const OR_MINUTES = 15
export const METRIC = 'VOL'

/** The playbook trades options of these, and shares of the rest. */
export const exitMinuteOf = (symbol: string): number => (['QQQ', 'SPY'].includes(symbol) ? S4_MINUTE.options : S4_MINUTE.shares)

/** A setup of a run, as the backend keeps it. */
export type BenchSetup = {
  symbol: string
  session_date: string
  rule: Signal['rule']
  direction: Direction
  time: number
  level_name: string
  level_price: number
  entry: number
  stop: number
  target: number | null
  regime: Signal['regime']
  blocked: string[]
  repeated: boolean
  result_r: number | null
  mfe_r: number | null
  mae_r: number | null
  first_touch: Outcome['first']
  ended: Ended | null
  exit_time: number | null
}

type GexProfile = NonNullable<Parameters<typeof detectorContext>[0]>

/** What was recorded of a ticker for one of its sessions. */
export type SessionData = {
  symbol: string
  session: string
  // Its 1-minute candles and those of the sessions a chart has before it
  candles: readonly Candle[]
  daily: readonly Candle[]
  snapshots: readonly SnapshotAt[]
  // By snapshot id: those neededSnapshots names
  profileOf: (id: number) => GexProfile | null
  samples: readonly BookSample[]
}

export type Options = {
  params?: Partial<DetectorParams>
  // S4's, instead of the ticker's own
  exitMinute?: number
  // 1m where none is given
  interval?: ChartInterval
}

// signals: what each of the setups was, in the same order
export type SessionRun = { setups: BenchSetup[]; signals: Signal[]; missing: string[] }

// The chart's candles, from the recorded 1-minute ones
export const chartCandles = (minutes: readonly Candle[], interval: ChartInterval) =>
  interval === '1m' ? minutes : gathered(minutes, interval)

/** The ids of the snapshots a session's confirmation candles are read with. */
export function neededSnapshots(
  minutes: readonly Candle[],
  snapshots: readonly SnapshotAt[],
  interval: ChartInterval = '1m',
): number[] {
  const ids = confirmationCandles(chartCandles(minutes, interval), interval, Infinity)!.flatMap((bar) => snapshotAt(snapshots, bar.end)?.id ?? [])
  return [...new Set(ids)]
}

/** Each session with regular candles, with them and those of the `history` sessions a chart loads, itself included. */
export function sessionWindows(minutes: readonly Candle[], history: number): { session: string; candles: Candle[] }[] {
  const days = new Map<string, Candle[]>()
  for (const candle of minutes) {
    const session = candleSession(candle)
    const held = days.get(session)
    if (held) held.push(candle)
    else days.set(session, [candle])
  }
  const sessions = [...days.keys()].filter((session) => regularCandles(days.get(session)!).length)
  return sessions.map((session, i) => ({
    session,
    candles: sessions.slice(Math.max(0, i - history + 1), i + 1).flatMap((one) => days.get(one)!),
  }))
}

/**
 * Each signal with what its trade gave. A setup confirmed again (same rule,
 * direction and level) while the trade of the earlier one is still open is
 * the same trade: marked as repeated, not one more. A blocked one holds
 * nothing open for a confirmed one.
 */
export function tradesOf(signals: readonly Signal[], after: After) {
  // Until when each trade is open, by rule, direction and level
  const open = { confirmed: new Map<string, number>(), blocked: new Map<string, number>() }
  return signals.map((signal) => {
    const { rule, direction, level, time, blocked } = signal
    const outcome = simulate(signal, after)
    const key = `${rule} ${direction} ${level.name}`
    const openOfKind = blocked.length ? open.blocked : open.confirmed
    const repeated = time < (open.confirmed.get(key) ?? 0) || time < (openOfKind.get(key) ?? 0)
    if (!repeated && outcome) openOfKind.set(key, outcome.exitTime)
    return { signal, outcome, repeated }
  })
}

/** The setups of a session, the blocked ones too, each with what it gave. */
export function runSession(data: SessionData, options: Options = {}): SessionRun {
  const { symbol, session, candles, daily, snapshots, profileOf, samples } = data
  const exitMinute = options.exitMinute ?? exitMinuteOf(symbol)
  const interval = options.interval ?? '1m'
  const chart = chartCandles(candles, interval)
  const own = candles.filter((candle) => candleSession(candle) === session)
  const minutes = regularCandles(own)
  const wallsAt = liveWalls(samples, WALL_OPTIONS)
  const last = minutes.at(-1)
  const found = detect({
    candles: chart,
    interval,
    now: last ? last.time + 60 : 0,
    atr: atr(daily, chart),
    orMinutes: OR_MINUTES,
    params: options.params,
    contextAt: (time) => {
      const snapshot = snapshotAt(snapshots, time)
      return detectorContext(snapshot && profileOf(snapshot.id), METRIC, wallsAt(time), undefined)
    },
  })!

  const missing = [...found.missing]
  if (!snapshots.length) missing.push('no GEX: no zero gamma nor regime')
  if (!samples.length) missing.push('no book: no walls')
  if (!own.some((candle) => candle.premarket)) missing.push('no pre-market candles: no PMH nor PML')
  if (candles.length === own.length) missing.push('no earlier session: no PDH nor PDL')
  if (last && minuteET(last.time) + 1 < exitMinute) missing.push(`candles end at ${clockOf(minuteET(last.time) + 1)}`)

  const after = { minutes, confirmations: found.candles, exitMinute }
  const setups = tradesOf(found.signals, after).map(({ signal, outcome, repeated }): BenchSetup => {
    const { rule, direction, level, time, entry, stop, target, regime, blocked } = signal
    return {
      symbol,
      session_date: session,
      rule,
      direction,
      time,
      level_name: level.name,
      level_price: level.price,
      entry,
      stop,
      target,
      regime,
      blocked,
      repeated,
      result_r: outcome?.r ?? null,
      mfe_r: outcome?.mfe ?? null,
      mae_r: outcome?.mae ?? null,
      first_touch: outcome?.first ?? null,
      ended: outcome?.ended ?? null,
      exit_time: outcome?.exitTime ?? null,
    }
  })
  return { setups, signals: found.signals, missing }
}

/** The figures of a group of trades; those with no time to trade count in none but `count`. */
export type Figures = {
  count: number
  // How they ended, of those traded
  ended: Record<Ended, number>
  traded: number
  meanR: number | null
  totalR: number
}

export type RuleSummary = {
  rule: string
  confirmed: Figures
  // What the blocked ones would have given, and how many each N kept out
  blocked: Figures
  n1: number
  n2: number
  repeated: number
}

export function figures(setups: readonly BenchSetup[]): Figures {
  const ended: Figures['ended'] = { target: 0, stop: 0, 'break-even': 0, S3: 0, S4: 0 }
  let traded = 0
  let total = 0
  for (const setup of setups) {
    if (setup.ended === null) continue
    ended[setup.ended]++
    traded++
    total += setup.result_r!
  }
  return { count: setups.length, ended, traded, meanR: traded ? round2(total / traded) : null, totalR: round2(total) }
}

/** The run per rule, and in all; repeats are only counted as such. */
export function summarize(setups: readonly BenchSetup[]): RuleSummary[] {
  const of = (rule: string, those: readonly BenchSetup[]): RuleSummary => {
    const counted = those.filter((setup) => !setup.repeated)
    const blocked = counted.filter((setup) => setup.blocked.length)
    const by = (n: string) => blocked.filter((setup) => setup.blocked.some((why) => why.startsWith(n))).length
    return {
      rule,
      confirmed: figures(counted.filter((setup) => !setup.blocked.length)),
      blocked: figures(blocked),
      n1: by('N1'),
      n2: by('N2'),
      repeated: those.length - counted.length,
    }
  }
  const rules = [...new Set(setups.map((setup) => setup.rule))].sort()
  return [...rules.map((rule) => of(rule, setups.filter((setup) => setup.rule === rule))), of('All', setups)]
}
