// The test bench's second step (spec 70): which confirmed setups the model is
// asked about, and what it is asked with, the briefing the page would have
// built when each was confirmed. Pure.

import { chartCandles, METRIC, OR_MINUTES, type BenchSetup, type ChartInterval, type SessionData } from './bench.ts'
import { buildBriefing, type BriefingSource } from './companion.ts'
import type { Signal } from './detectors.ts'
import { intervalSeconds } from './interval.ts'
import { WALL_OPTIONS } from './liquidity.ts'
import { NOTHING_LOADED } from './loaded.ts'
import { snapshotAt } from './replay.ts'
import { setupText } from './setupWakes.ts'

export const SAMPLE_CAP = 100

/** A session with its snapshots' whole profiles, which the briefing reads. */
export type BriefedData = Omit<SessionData, 'profileOf'> & { profileOf: (id: number) => BriefingSource['profile'] }

function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/**
 * At most cap of the confirmed setups that have a result, at random and spread
 * over the sessions: each gives one before any gives a second. In time order.
 */
export function sampleSetups<T>(items: readonly T[], setupOf: (item: T) => BenchSetup, cap: number, random = Math.random): T[] {
  const sessions = new Map<string, T[]>()
  for (const item of items) {
    const { symbol, session_date, blocked, repeated, ended } = setupOf(item)
    if (blocked.length || repeated || ended === null) continue
    const key = `${symbol} ${session_date}`
    sessions.set(key, [...(sessions.get(key) ?? []), item])
  }
  const queues = shuffled([...sessions.values()], random).map((queue) => shuffled(queue, random))
  const rounds = Math.max(0, ...queues.map((queue) => queue.length))
  const picked = Array.from({ length: rounds }, (_, round) => queues.flatMap((queue) => queue.slice(round, round + 1)))
    .flat()
    .slice(0, cap)
  return picked.sort((a, b) => setupOf(a).time - setupOf(b).time)
}

/**
 * What a signal is asked about with: what a live wake sends, built from what
 * was recorded by the close of its confirmation candle. The price is that
 * candle's close. Drawings have no date and past cards aren't the bench's, so
 * neither goes.
 */
export function benchQuestion(data: BriefedData, signal: Signal, interval: ChartInterval = '1m') {
  const { symbol, session, daily, snapshots, profileOf } = data
  const now = signal.time
  const length = intervalSeconds(interval)
  const candles = chartCandles(
    data.candles.filter((candle) => candle.time < now),
    interval,
  ).filter((candle) => candle.time + length <= now)
  const samples = data.samples.filter((sample) => sample.time <= now)
  const snapshot = snapshotAt(snapshots, now)
  // As a wake's setup goes: the signal without what blocks it
  const setup: Omit<Signal, 'blocked'> & { blocked?: string[] } = { ...signal }
  delete setup.blocked
  const text = setupText(signal)
  const briefing = buildBriefing(
    {
      symbol,
      interval,
      candles,
      daily,
      price: candles.at(-1)?.close ?? null,
      orShown: true,
      orMinutes: OR_MINUTES,
      profile: snapshot && profileOf(snapshot.id),
      metric: METRIC,
      latestSession: session,
      loaded: NOTHING_LOADED,
      samples,
      wallOptions: WALL_OPTIONS,
      drawings: undefined,
      previous: [],
    },
    now * 1000,
    { wokenBy: text },
  )
  return { briefing, text, setup }
}
