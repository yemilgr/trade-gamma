// The replay of a session (spec 64, ADR 0025): a clock over what was recorded
// of it, and what was known at each instant. Pure. Times are Unix seconds.

import type { Interval } from './interval.ts'
import { alignedStart, candleEnd, dateET } from './time.ts'
import type { BookSample, Candle, Group } from './types.ts'

export const REPLAY_SPEEDS = [1, 5, 15, 60, 300] as const
export type ReplaySpeed = (typeof REPLAY_SPEEDS)[number]

/** How long a step of the clock is. */
export const MINUTE = 60

export type Bounds = { start: number; end: number }

/** A snapshot of a session, by its id and when it was taken. */
export type SnapshotAt = { id: number; time: number }

/** The date (ET) a candle or an instant is of. */
export const dateOf = (time: number): string => dateET(new Date(time * 1000))

/** The regular candles of a session among candles of several. */
export function sessionCandles(candles: readonly Candle[], session: string): Candle[] {
  return candles.filter((candle) => !candle.premarket && dateOf(candle.time) === session)
}

/** What a chart has before the session opens: the sessions before it and its own pre-market. */
export function historyBefore(candles: readonly Candle[], session: string): Candle[] {
  return candles.filter((candle) => {
    const date = dateOf(candle.time)
    return date < session || (date === session && candle.premarket === true)
  })
}

/**
 * From the first minute any of them opened to where the last one closed: what
 * the clock runs over; null with no minutes.
 */
export function boundsOf(minutes: readonly (readonly Candle[])[]): Bounds | null {
  let start = Infinity
  let end = -Infinity
  for (const list of minutes) {
    if (list.length === 0) continue
    start = Math.min(start, list[0].time)
    end = Math.max(end, list[list.length - 1].time + MINUTE)
  }
  return start < end ? { start, end } : null
}

/** The clock moved by so many seconds, kept within the session. */
export function moved(clock: number, seconds: number, { start, end }: Bounds): number {
  return Math.min(end, Math.max(start, clock + seconds))
}

/** How many of items, in time order, are at or before clock. */
export function countUpTo<T>(items: readonly T[], clock: number, timeOf: (item: T) => number): number {
  let low = 0
  let high = items.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (timeOf(items[middle]) <= clock) low = middle + 1
    else high = middle
  }
  return low
}

/** The last snapshot taken at or before clock, or null before the first. */
export function snapshotAt(snapshots: readonly SnapshotAt[], clock: number): SnapshotAt | null {
  return snapshots[countUpTo(snapshots, clock, (snapshot) => snapshot.time) - 1] ?? null
}

const startOfMinute = (time: number): number => Math.floor(time / MINUTE) * MINUTE

/** The candle of the prices heard in a minute, or null with none. */
function candleOf(time: number, prices: readonly number[], volume: number | null): Candle | null {
  if (prices.length === 0) return null
  return {
    time,
    open: prices[0],
    high: Math.max(...prices),
    low: Math.min(...prices),
    close: prices[prices.length - 1],
    volume,
  }
}

/**
 * The minute in progress at clock, from what was recorded of it before then:
 * the trades on an exchange (a group's price is its mean), else the middle of
 * the book's best bid and ask; null with neither. Groups and samples in time
 * order.
 */
export function formingMinute(groups: readonly Group[], samples: readonly BookSample[], clock: number): Candle | null {
  const from = startOfMinute(clock)
  // A group is of a whole second, over once the clock is past it
  const trades = groups
    .slice(countUpTo(groups, from - 1, (group) => group.time), countUpTo(groups, clock - 1, (group) => group.time))
    .filter((group) => group.venue === 'exchange')
  if (trades.length > 0) {
    const volume = trades.reduce((sum, group) => sum + group.volume, 0)
    return candleOf(from, trades.map((group) => group.price), volume)
  }
  const mids = samples
    .slice(countUpTo(samples, from - 1, (sample) => sample.time), countUpTo(samples, clock, (sample) => sample.time))
    .flatMap((sample) =>
      sample.bids.length > 0 && sample.asks.length > 0
        ? [Math.round((sample.bids[0][0] + sample.asks[0][0]) * 50) / 100]
        : [],
    )
  return candleOf(from, mids, null)
}

/**
 * The 1-minute pieces of the session known at clock: the minutes closed by
 * then and, short of the end, the one in progress.
 */
export function piecesAt(
  minutes: readonly Candle[],
  groups: readonly Group[],
  samples: readonly BookSample[],
  clock: number,
  end: number,
): Candle[] {
  const closed = minutes.slice(0, countUpTo(minutes, clock - MINUTE, (candle) => candle.time))
  const forming = clock < end && clock > startOfMinute(clock) ? formingMinute(groups, samples, clock) : null
  return forming ? [...closed, forming] : closed
}

/**
 * The pieces gathered into the candles of a chart's interval. starts are the
 * times IB gave the session's candles, so they line up as its own do; past the
 * last of them they go on as IB aligns them.
 */
export function fold(pieces: readonly Candle[], starts: readonly number[], interval: Interval): Candle[] {
  const out: Candle[] = []
  for (const piece of pieces) {
    const time = bucketOf(piece.time, starts, interval)
    const last = out.at(-1)
    if (last?.time !== time) {
      out.push({ ...piece, time })
      continue
    }
    last.high = Math.max(last.high, piece.high)
    last.low = Math.min(last.low, piece.low)
    last.close = piece.close
    if (piece.volume !== null) last.volume = (last.volume ?? 0) + piece.volume
  }
  return out
}

function bucketOf(time: number, starts: readonly number[], interval: Interval): number {
  if (starts.length === 0) return alignedStart(time, interval)
  const index = countUpTo(starts, time, (start) => start) - 1
  // Before the first of them: it's of the first
  if (index < 0) return starts[0]
  const start = starts[index]
  return index === starts.length - 1 && time >= candleEnd(start, interval) ? alignedStart(time, interval) : start
}
