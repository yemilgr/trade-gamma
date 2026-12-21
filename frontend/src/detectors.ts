// The playbook's setup detectors (spec 70, ADR 0029): E1-E4 over a session's
// confirmation candles, their states and prices, N1 and N2 as filters and the
// regime of G1, G2 and N3. Pure, and it keeps nothing: the same candles and
// context give the same answer, so the page, the replay and a Node script
// over recorded sessions all run it. A change to a rule's text in the playbook
// doesn't change it. Times are Unix seconds.

import { openingRange, OPEN_MINUTE, premarketLevels, previousDayLevels, rvol, vwap, type OrMinutes, type Segment } from './indicators.ts'
import { intervalSeconds, type Interval } from './interval.ts'
import { walls, type WallOptions } from './liquidity.ts'
import { regularCandles } from './premarket.ts'
import { priceText } from './priceText.ts'
import { countUpTo } from './replay.ts'
import { alignedStart, candleSession, clockOf, minuteET } from './time.ts'
import type { BookSample, Candle } from './types.ts'

/** The playbook's numbers. M, the stop's margin and the rearm are fractions of the daily ATR. */
export type DetectorParams = {
  margin: number
  stopMargin: number
  rearm: number
  minR: number
  // E2: the candles the price was coming on one side of the VWAP
  sideCandles: number
  // E3: the candles the retest has
  retestCandles: number
  // E4
  minRvol: number
  // N1: entries from this minute of the day (ET) and before this one
  openMinute: number
  closeMinute: number
}

// S4: the minute of the day (ET) by which a holding is closed
export const S4_MINUTE = { options: 15 * 60 + 30, shares: 15 * 60 + 55 }

export const PLAYBOOK: DetectorParams = {
  margin: 0.03,
  stopMargin: 0.03,
  rearm: 0.1,
  minR: 1.5,
  sideCandles: 3,
  retestCandles: 6,
  minRvol: 1.5,
  openMinute: 9 * 60 + 35,
  closeMinute: 15 * 60 + 30,
}

export type Rule = 'E1' | 'E2' | 'E3' | 'E4'
export type Direction = 'long' | 'short'
export type Regime = 'G1' | 'G2' | 'N3'

/** Holds once a confirmation candle closes on that side of the level; the VWAP moves. */
export type Invalidation = { level: number | 'VWAP'; side: 'above' | 'below'; label: string }

export type NamedLevel = { name: string; price: number }

/** A confirmed setup, at the close (time) of its confirmation candle; blocked says which N keeps it from being one. */
export type Signal = {
  rule: Rule
  direction: Direction
  level: NamedLevel
  time: number
  entry: number
  stop: number
  // The first level in the way; none with no level there
  target: number | null
  invalidation: Invalidation
  regime: Regime | null
  blocked: string[]
}

export type SetupStatus = 'armed' | 'confirmed' | 'blocked' | 'invalidated' | 'expired'

/** Where a setup is now; one with none is inactive. since: when it was armed, time: when it became what it is. */
export type Setup = {
  key: string
  rule: Rule
  direction: Direction
  state: SetupStatus
  level: NamedLevel
  since: number
  time: number
  signal: Signal | null
}

/** What is known at an instant besides the candles: the GEX's levels, the live walls and the drawn lines. */
export type DetectorContext = {
  zeroGamma?: number | null
  majorPositive?: number | null
  majorNegative?: number | null
  // What the majors are called: VOL+ and VOL−, or OI's
  metric?: string
  walls?: readonly number[]
  lines?: readonly number[]
}

export type DetectorInput = {
  // The source chart's, earlier sessions too: the last session's are looked at
  candles: readonly Candle[]
  interval: Interval
  // Only what closed by now is looked at
  now: number
  // The daily ATR (indicators.ts's atr, of the daily candles)
  atr: number | null
  // The chart's opening range; the playbook's 15 where it shows none
  orMinutes: OrMinutes
  // What was known at the close of a confirmation candle
  contextAt: (time: number) => DetectorContext
  params?: Partial<DetectorParams>
}

export type ConfirmationCandle = Candle & { end: number; volume: number | null }

export type Detection = {
  // The session's closed confirmation candles, with their VWAP
  candles: (ConfirmationCandle & { vwap: number | null })[]
  setups: Setup[]
  // Every setup confirmed in the session, the blocked ones too, oldest first
  signals: Signal[]
  // At the last closed candle
  regime: Regime | null
  missing: string[]
}

// Of which interval the confirmation candle is, by the chart's
const CONFIRMATION: Partial<Record<Interval, Interval>> = { '1m': '2m', '2m': '2m', '5m': '5m' }

/** Whether a chart of this interval has a confirmation candle. */
export const hasConfirmation = (interval: Interval): boolean => CONFIRMATION[interval] !== undefined

/** The candles gathered into those of a longer interval, each with when it ends. */
export function gathered(candles: readonly Candle[], interval: Interval): ConfirmationCandle[] {
  const length = intervalSeconds(interval)
  const out: ConfirmationCandle[] = []
  for (const candle of candles) {
    const time = alignedStart(candle.time, interval)
    const last = out.at(-1)
    if (last?.time !== time) {
      out.push({ ...candle, time, end: time + length })
      continue
    }
    last.high = Math.max(last.high, candle.high)
    last.low = Math.min(last.low, candle.low)
    last.close = candle.close
    if (candle.volume !== null) last.volume = (last.volume ?? 0) + candle.volume
  }
  return out
}

/** The closed confirmation candles of the regular hours: 2m and 5m ones as they are, 1m ones in twos; null at another interval. */
export function confirmationCandles(
  candles: readonly Candle[],
  interval: Interval,
  now: number,
): ConfirmationCandle[] | null {
  const of = CONFIRMATION[interval]
  return of ? gathered(regularCandles(candles), of).filter((candle) => candle.end <= now) : null
}

// The confirmation candles, each with the chart's VWAP at the last of its candles
function withVwap(confirmations: readonly ConfirmationCandle[], regular: readonly Candle[]): Bar[] {
  const values = new Map((vwap(regular)[0] ?? []).map((point) => [point.time, point.value]))
  return confirmations.map((candle) => {
    const inside = regular.findLast((one) => one.time < candle.end)
    const value = inside && values.get(inside.time)
    return { ...candle, vwap: value === undefined ? null : round4(value) }
  })
}

// Whether a confirmation candle closed on the invalidation's side of its level
export function closedAcross({ level, side }: Invalidation, bar: { close: number; vwap: number | null }): boolean {
  const price = level === 'VWAP' ? bar.vwap : level
  return price !== null && (side === 'above' ? bar.close > price : bar.close < price)
}

/**
 * When an invalidation held: the end of the first confirmation candle that
 * closed, after since and by now, on its side of its level (the VWAP at its
 * value then); null while it hasn't, and at an interval with no confirmation
 * candle.
 */
export function invalidatedAt(
  invalidation: Invalidation,
  candles: readonly Candle[],
  interval: Interval,
  now: number,
  since: number,
): number | null {
  const confirmations = confirmationCandles(candles, interval, now)
  if (!confirmations) return null
  const bars = withVwap(confirmations, regularCandles(candles))
  return bars.find((bar) => bar.end > since && closedAcross(invalidation, bar))?.end ?? null
}

/**
 * The prices of the walls alive at an instant, from the samples taken by then
 * alone, so a replayed or recorded session knows no more than the live one
 * did. Each instant is worked out once: give the same `worked` to keep what
 * was found as the samples grow.
 */
export function liveWalls(
  samples: readonly BookSample[],
  options: WallOptions,
  worked = new Map<string, number[]>(),
): (time: number) => number[] {
  return (time) => {
    const count = countUpTo(samples, time, (sample) => sample.time)
    const key = `${time} ${count} ${options.floor} ${options.minSeconds}`
    let found = worked.get(key)
    if (!found) {
      found = walls(samples.slice(0, count), options).flatMap((wall) => (wall.alive ? [wall.price] : []))
      worked.set(key, found)
    }
    return found
  }
}

const round4 = (value: number) => Math.round(value * 10_000) / 10_000

/** The regime at a price: N3 within M of the zero gamma; none without it. */
function regimeOf(price: number, zeroGamma: number | null | undefined, margin: number): Regime | null {
  if (zeroGamma == null) return null
  if (Math.abs(price - zeroGamma) < margin) return 'N3'
  return price > zeroGamma ? 'G1' : 'G2'
}

type Bar = ConfirmationCandle & { vwap: number | null }

// 1 above the level, -1 below
type Side = 1 | -1

const directionOf = (side: Side): Direction => (side === 1 ? 'long' : 'short')

// The side the price was on, away from the level, at a candle's close: null within M of it
const outsideOf = (close: number, level: number, margin: number): Side | null =>
  close > level + margin ? 1 : close < level - margin ? -1 : null

// Whether a candle reaches within M of a level from that side
const reaches = (bar: Bar, level: number, side: Side, margin: number) =>
  side === 1 ? bar.low <= level + margin : bar.high >= level - margin

const maximum = (candles: readonly Candle[]) => Math.max(...candles.map((candle) => candle.high))
const minimum = (candles: readonly Candle[]) => Math.min(...candles.map((candle) => candle.low))

const lastValue = (segments: Segment[]) => segments.at(-1)?.at(-1)?.value

/** The setups of the last session of the candles; null at an interval with no confirmation candle. */
export function detect(input: DetectorInput): Detection | null {
  const { candles, interval, now, atr, orMinutes, contextAt } = input
  const params = { ...PLAYBOOK, ...input.params }
  const of = CONFIRMATION[interval]
  if (!of) return null
  const known = candles.filter((candle) => candle.time < now)
  const regular = regularCandles(known)
  const every = confirmationCandles(known, interval, now)!
  // The last session heard of, its pre-market too: before the open there is nothing of it yet
  const newest = known.at(-1)
  const session = newest ? candleSession(newest) : null
  const missing: string[] = []
  const nothing = { candles: [], setups: [], signals: [], regime: null, missing }
  if (session === null) return nothing
  if (atr === null) {
    missing.push('No ATR: no setup can be measured')
    return nothing
  }

  const bars = withVwap(every.filter((candle) => candleSession(candle) === session), regular)
  const volumes = new Map((rvol(every)[0] ?? []).map((point) => [point.time, point.value]))

  // Levels of the whole session: the day before's, the pre-market's and the opening range's
  const before = previousDayLevels(known)
  const premarket = premarketLevels(known)
  const range = openingRange(known, orMinutes, interval)
  const rangeOver = ({ end }: ConfirmationCandle) => minuteET(end) > OPEN_MINUTE + orMinutes
  const orh = lastValue(range.high)
  const orl = lastValue(range.low)
  if (range.status.state === 'not-divisible') missing.push(`E4: the ${orMinutes}m opening range doesn't fit ${interval} candles`)

  const margin = params.margin * atr
  if (!bars.length) return nothing
  const setups = new Map<string, Setup & { armedAt: number }>()
  // Setups that failed or expired, until the price moves away from their level
  const disarmed = new Set<string>()
  const signals: Signal[] = []
  let gex = false

  const levelsAt = (bar: Bar, context: DetectorContext): NamedLevel[] => {
    const metric = context.metric ?? 'VOL'
    const named: [string, number | null | undefined][] = [
      [`${metric}+`, context.majorPositive],
      [`${metric}−`, context.majorNegative],
      ['Zero gamma', context.zeroGamma],
      ['VWAP', bar.vwap],
      ['PDH', lastValue(before.pdh)],
      ['PDL', lastValue(before.pdl)],
      ['PMH', lastValue(premarket.pmh)],
      ['PML', lastValue(premarket.pml)],
      ['ORH', rangeOver(bar) ? orh : null],
      ['ORL', rangeOver(bar) ? orl : null],
      ...(context.walls ?? []).map((price): [string, number] => ['wall', price]),
      ...(context.lines ?? []).map((price): [string, number] => ['line', price]),
    ]
    return named.flatMap(([name, price]) => (price == null ? [] : [{ name, price: round4(price) }]))
  }

  const look = (bar: Bar, i: number) => {
    const previous = bars[i - 1]
    const context = contextAt(bar.end)
    const levels = levelsAt(bar, context)
    const metric = context.metric ?? 'VOL'
    const majors = levels.filter(({ name }) => name === `${metric}+` || name === `${metric}−`)
    if (majors.length) gex = true
    const e1Key = (level: NamedLevel) => `E1:${level.name}:${level.price}`
    // The price of the level a key's setup is on, as it is at this candle
    const priceOf = (key: string): number | null => {
      if (key === 'E2' || key === 'E3') return bar.vwap
      if (key === 'E4:long') return orh ?? null
      if (key === 'E4:short') return orl ?? null
      return majors.find((level) => e1Key(level) === key)?.price ?? null
    }

    const fail = (setup: Setup, state: 'invalidated' | 'expired') => {
      setup.state = state
      setup.time = bar.end
      disarmed.add(setup.key)
    }

    for (const setup of setups.values()) {
      if (setup.state === 'confirmed') {
        if (closedAcross(setup.signal!.invalidation, bar)) fail(setup, 'invalidated')
      }
      // A major that moved leaves nothing to wait for
      else if (setup.state === 'armed' && setup.rule === 'E1' && priceOf(setup.key) === null) setups.delete(setup.key)
    }

    if (!previous) return priceOf

    const arm = (key: string, rule: Rule, side: Side, level: NamedLevel) => {
      const setup = { key, rule, direction: directionOf(side), state: 'armed' as const, level, since: bar.end, time: bar.end, signal: null, armedAt: i }
      setups.set(key, setup)
      return setup
    }

    const confirm = (setup: Setup & { armedAt: number }, price: number, extra: NamedLevel[] = []) => {
      const long = setup.direction === 'long'
      const side = long ? 'below' : 'above'
      const entry = bar.close
      const stop = round4(
        long ? Math.min(bar.low, price) - params.stopMargin * atr : Math.max(bar.high, price) + params.stopMargin * atr,
      )
      const ahead = [...levels, ...extra].map((level) => level.price).filter((one) => (long ? one > entry : one < entry))
      const target = ahead.length ? (long ? Math.min(...ahead) : Math.max(...ahead)) : null
      const onVwap = setup.rule === 'E2' || setup.rule === 'E3'
      const name = onVwap ? 'VWAP' : setup.level.name
      const minute = minuteET(bar.end)
      const blocked: string[] = []
      if (minute < params.openMinute) blocked.push(`N1: before ${clockOf(params.openMinute)}`)
      if (minute >= params.closeMinute) blocked.push(`N1: after ${clockOf(params.closeMinute)}`)
      const reward = target === null ? null : Math.abs(target - entry) / Math.abs(entry - stop)
      if (reward === null) blocked.push('N2: no level in the way to aim at')
      // Cut, not rounded: 1.49R must not read as the 1.5R it falls short of
      else if (reward < params.minR - 1e-9) blocked.push(`N2: target ${(Math.floor(reward * 10) / 10).toFixed(1)}R away`)
      const signal: Signal = {
        rule: setup.rule,
        direction: setup.direction,
        level: { name, price },
        time: bar.end,
        entry,
        stop,
        target,
        invalidation: {
          level: onVwap ? 'VWAP' : price,
          side,
          label: `${of} close ${side} ${name}${onVwap ? '' : ` ${priceText(price)}`}`,
        },
        regime: regimeOf(entry, context.zeroGamma, margin),
        blocked,
      }
      signals.push(signal)
      Object.assign(setup, { state: blocked.length ? 'blocked' : 'confirmed', level: signal.level, time: bar.end, signal })
    }

    // E1 and E2: a touch from outside that doesn't cross, then a close away
    const bounce = (key: string, rule: 'E1' | 'E2', level: NamedLevel, was: number, comingFrom: (side: Side) => boolean, extra: (side: Side, armedAt: number) => NamedLevel[]) => {
      let setup = setups.get(key)
      if (setup?.state !== 'armed') {
        const side = outsideOf(previous.close, was, margin)
        if (disarmed.has(key) || side === null || !reaches(bar, level.price, side, margin) || !comingFrom(side)) return
        setup = arm(key, rule, side, level)
      }
      const side: Side = setup.direction === 'long' ? 1 : -1
      setup.level = level
      if ((bar.close - level.price) * side < 0) fail(setup, 'invalidated')
      else if (outsideOf(bar.close, level.price, margin) === side) confirm(setup, level.price, extra(side, setup.armedAt))
    }

    for (const level of majors) bounce(e1Key(level), 'E1', level, level.price, () => true, () => [])

    if (bar.vwap !== null && previous.vwap !== null) {
      const value = bar.vwap
      const onSide = (one: Bar, side: Side) => one.vwap !== null && (one.close - one.vwap) * side > 0
      bounce(
        'E2',
        'E2',
        { name: 'VWAP', price: value },
        previous.vwap,
        (side) => i >= params.sideCandles && bars.slice(i - params.sideCandles, i).every((one) => onSide(one, side)),
        // The previous high or low of the move: of the candles on this side before the touch
        (side, armedAt) => {
          let first = armedAt
          while (first > 0 && onSide(bars[first - 1], side)) first--
          const move = bars.slice(first, armedAt)
          return move.length ? [{ name: 'move', price: side === 1 ? maximum(move) : minimum(move) }] : []
        },
      )

      const reclaim = setups.get('E3')
      if (reclaim?.state === 'armed') {
        const side: Side = reclaim.direction === 'long' ? 1 : -1
        reclaim.level = { name: 'VWAP', price: value }
        if ((bar.close - value) * side < 0) fail(reclaim, 'invalidated')
        else if (outsideOf(previous.close, previous.vwap, margin) === side && reaches(bar, value, side, margin)) {
          confirm(reclaim, value)
        } else if (i - reclaim.armedAt >= params.retestCandles) fail(reclaim, 'expired')
      } else if (!disarmed.has('E3')) {
        for (const side of [1, -1] as const) {
          if (onSide(previous, side === 1 ? -1 : 1) && onSide(bar, side)) arm('E3', 'E3', side, { name: 'VWAP', price: value })
        }
      }
    }

    for (const [side, name, price] of [[1, 'ORH', orh], [-1, 'ORL', orl]] as const) {
      const key = `E4:${directionOf(side)}`
      // A candle of after the range that closes out of it, the one before inside
      if (price === undefined || minuteET(bar.time) < OPEN_MINUTE + orMinutes || disarmed.has(key)) continue
      if ((bar.close - price) * side <= 0 || (previous.close - price) * side > 0) continue
      const volume = volumes.get(bar.time)
      if (volume === undefined) {
        if (!missing.includes('E4: no RVOL')) missing.push('E4: no RVOL')
      } else if (volume >= params.minRvol) confirm(arm(key, 'E4', side, { name, price }), price)
    }
    return priceOf
  }

  bars.forEach((bar, i) => {
    const priceOf = look(bar, i)
    // After the candle, so that the one that moves away is no new touch
    for (const key of disarmed) {
      const price = priceOf(key)
      if (price === null || Math.abs(bar.close - price) > params.rearm * atr) disarmed.delete(key)
    }
  })

  if (!gex) missing.push('E1: no GEX')
  const latest = bars.at(-1)!
  return {
    candles: bars,
    setups: [...setups.values()].map(asSetup),
    signals,
    regime: regimeOf(latest.close, contextAt(latest.end).zeroGamma, margin),
    missing,
  }
}

// A setup without what is only the loop's
function asSetup({ key, rule, direction, state, level, since, time, signal }: Setup): Setup {
  return { key, rule, direction, state, level, since, time, signal }
}
