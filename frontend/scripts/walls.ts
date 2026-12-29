// Does the price respect a liquidity wall more than a price with none? Run over
// the sessions a backend has recorded with a book, with a backend up:
// `npm run walls -- QQQ SPY` (those two with no ticker). It only reads.
//
// A touch: a 1-minute candle reaches within M (0.03 daily ATR) of a level the
// candle before closed farther than M from. Held: a close k·M back on the side
// it came from before one k·M past the level, in 15 candles. A level counts
// again once a close is 0.1 ATR away. Each wall is compared with prices 3M and
// 5M from it with no wall (its "near"), and the VWAP and the GEX's levels with
// a wall on them with the same ones bare. The criteria of a big, an old and a
// coinciding wall were fixed before the first results
// (.scratch/09-mapa-de-liquidez/medicion-muros.md).

import { METRIC } from '../src/bench.ts'
import { atr, vwap } from '../src/indicators.ts'
import { sessionWindows } from '../src/bench.ts'
import { walls, WALL_OPTIONS } from '../src/liquidity.ts'
import { regularCandles } from '../src/premarket.ts'
import { snapshotAt } from '../src/replay.ts'
import { detectorContext } from '../src/setupPanel.ts'
import { candleSession } from '../src/time.ts'
import type { BookSample, Candle, Profile } from '../src/types.ts'

const M_OF_ATR = 0.03
const REARM_OF_ATR = 0.1
const HORIZON = 15
const NEAR_OFFSETS = [-5, -3, 3, 5]
const BIG_INTENSITY = 0.8
const OLD_SECONDS = 600
// k: the barrier in margins; from: 0 counts the touch candle's close, 1 starts at the next one
const VARIANTS = [{ k: 1, from: 0 }, { k: 1, from: 1 }, { k: 2, from: 0 }]

type Group = 'wall' | 'near' | 'vwap' | 'gex'
type Outcome = 'held' | 'broke' | 'none'
type Row = { symbol: string; session: string; group: Group; tags: ReadonlySet<string>; variant: number; out: Outcome }
type Level = { key: string; price: number; tags: string[] }
type Recorded = { minutes: Candle[]; daily: Candle[]; history_sessions: number }

const base = `http://127.0.0.1:${process.env.API_PORT ?? 8000}/api`

async function api<T>(path: string): Promise<T> {
  // A session's walls take seconds of this thread: let it see the connections the backend closed
  // meanwhile, or the next request goes down a dead one
  await new Promise((done) => setTimeout(done, 10))
  const response = await fetch(`${base}${path}`)
  if (!response.ok) throw new Error(`${path}: ${response.status} ${await response.text()}`)
  return response.json() as Promise<T>
}

/** The touches of a session, each with what came after; none without a book or an ATR. */
async function measure(symbol: string, session: string, candles: readonly Candle[], daily: readonly Candle[]): Promise<Row[]> {
  const name = encodeURIComponent(symbol)
  const { samples } = await api<{ samples: BookSample[] }>(`/liquidity/${name}?date=${session}`)
  const minutes = regularCandles(candles.filter((candle) => candleSession(candle) === session))
  const range = atr(daily, minutes)
  if (!samples.length || range === null) return []
  const margin = M_OF_ATR * range
  const snapshots = (await api<{ id: number; ts: string }[]>(`/snapshots/${name}?date=${session}`)).map(
    ({ id, ts }) => ({ id, time: Date.parse(ts) / 1000 }),
  )
  const profiles = new Map<number, Profile>()
  const average = new Map((vwap(minutes)[0] ?? []).map((point) => [point.time, point.value]))
  // The levels touched: whether the price has been away since, and where they were
  const touched = new Map<string, { away: boolean; price: number }>()
  const rows: Row[] = []
  let count = 0
  for (let i = 1; i < minutes.length; i++) {
    const candle = minutes[i]
    const previous = minutes[i - 1]
    // Only what was known when the candle opened
    while (count < samples.length && samples[count].time <= candle.time) count++
    if (!count) continue
    const now = samples[count - 1].time
    const live = walls(samples.slice(0, count), WALL_OPTIONS).filter((wall) => wall.alive)
    const snapshot = snapshotAt(snapshots, candle.time)
    if (snapshot && !profiles.has(snapshot.id)) {
      profiles.set(snapshot.id, await api<Profile>(`/profile/${name}?snapshot=${snapshot.id}`))
    }
    const context = snapshot ? detectorContext(profiles.get(snapshot.id)!, METRIC, [], undefined) : null
    const gex = [context?.majorPositive, context?.majorNegative, context?.zeroGamma].filter((price) => price != null)
    const mean = average.get(previous.time)
    const on = (price: number | undefined, other: number) => price !== undefined && Math.abs(price - other) <= margin
    const walled = (price: number) => (live.some((wall) => on(wall.price, price)) ? 'wall' : 'bare')
    const tagged = live.map((wall) => {
      const big = wall.intensity >= BIG_INTENSITY
      const old = now - wall.start >= OLD_SECONDS
      const tags = ['all']
      if (big) tags.push('big')
      if (old) tags.push('old')
      if (big && old) tags.push('bigold')
      if (on(mean, wall.price)) tags.push('onvwap')
      if (gex.some((price) => on(price, wall.price))) tags.push('ongex')
      return { price: wall.price, tags }
    })
    const levels: Record<Group, Level[]> = {
      wall: tagged.map(({ price, tags }) => ({ key: `wall ${price}`, price, tags })),
      near: tagged.flatMap(({ price, tags }) =>
        NEAR_OFFSETS.map((offset) => ({ key: `near ${price} ${offset}`, price: price + offset * margin, tags })).filter(
          (level) => live.every((wall) => Math.abs(wall.price - level.price) >= 2 * margin),
        ),
      ),
      vwap: mean === undefined ? [] : [{ key: 'vwap', price: mean, tags: [walled(mean)] }],
      gex: gex.map((price) => ({ key: `gex ${price}`, price, tags: [walled(price)] })),
    }
    for (const [key, one] of touched) {
      const price = key === 'vwap' ? (mean ?? one.price) : one.price
      if (!one.away && Math.abs(previous.close - price) > REARM_OF_ATR * range) one.away = true
    }
    for (const group of ['wall', 'near', 'vwap', 'gex'] as const) {
      for (const { key, price, tags } of levels[group]) {
        if (touched.get(key)?.away === false) continue
        const fromOutside = Math.abs(previous.close - price) > margin
        if (!(fromOutside && candle.low <= price + margin && candle.high >= price - margin)) continue
        touched.set(key, { away: false, price })
        const side = previous.close > price ? 1 : -1
        VARIANTS.forEach(({ k, from }, variant) => {
          let out: Outcome = 'none'
          for (let j = i + from; j < Math.min(i + from + HORIZON, minutes.length); j++) {
            const distance = (minutes[j].close - price) * side
            if (distance >= k * margin) out = 'held'
            else if (distance <= -k * margin) out = 'broke'
            if (out !== 'none') break
          }
          rows.push({ symbol, session, group, tags: new Set(tags), variant, out })
        })
      }
    }
  }
  return rows
}

// Seeded, so a run over the same sessions prints the same intervals
let seed = 1
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647

/** The share held of each, their difference and its 95% interval, resampling whole sessions. */
function compare(a: readonly Row[], b: readonly Row[]): string {
  // By session: held and resolved touches of a, then of b
  const sessions = new Map<string, number[]>()
  for (const [at, rows] of [[0, a], [2, b]] as const) {
    for (const row of rows) {
      if (row.out === 'none') continue
      const key = `${row.symbol} ${row.session}`
      const counts = sessions.get(key) ?? [0, 0, 0, 0]
      sessions.set(key, counts)
      if (row.out === 'held') counts[at]++
      counts[at + 1]++
    }
  }
  const all = [...sessions.values()]
  const sum = (some: number[][]) => some.reduce((total, counts) => total.map((value, i) => value + counts[i]), [0, 0, 0, 0])
  const difference = (some: number[][]) => {
    const [held, of, otherHeld, otherOf] = sum(some)
    return 100 * (held / of - otherHeld / otherOf)
  }
  const [held, of, otherHeld, otherOf] = sum(all)
  if (!of || !otherOf) return 'no data'
  const drawn = Array.from({ length: 2000 }, () => difference(all.map(() => all[Math.floor(random() * all.length)])))
    .filter(Number.isFinite)
    .sort((x, y) => x - y)
  const percent = (part: number, whole: number) => `${((100 * part) / whole).toFixed(1)}% of ${whole}`
  const interval = `${drawn[Math.floor(drawn.length * 0.025)].toFixed(1)}, ${drawn[Math.floor(drawn.length * 0.975)].toFixed(1)}`
  return `${percent(held, of)}  vs  ${percent(otherHeld, otherOf)}  diff ${difference(all).toFixed(1)} [${interval}]`
}

const tickers = process.argv.slice(2).length ? process.argv.slice(2) : ['QQQ', 'SPY']
const rows: Row[] = []
for (const symbol of tickers) {
  const recorded = await api<Recorded>(`/bench/candles/${encodeURIComponent(symbol)}`)
  for (const { session, candles } of sessionWindows(recorded.minutes, recorded.history_sessions)) {
    const found = await measure(symbol, session, candles, recorded.daily)
    for (const row of found) rows.push(row)
    if (found.length) process.stderr.write(`\r${symbol} ${session}   `)
  }
}
process.stderr.write('\r')

const sessions = new Set(rows.map((row) => `${row.symbol} ${row.session}`))
console.log(`${tickers.join(', ')}: ${sessions.size} sessions with a book`)
VARIANTS.forEach(({ k, from }, variant) => {
  console.log(`\nBarrier ${k}M, ${from ? 'from the next candle' : "the touch candle's close counts"}`)
  const pick = (group: Group, tag: string, symbol?: string) =>
    rows.filter((row) => row.variant === variant && row.group === group && row.tags.has(tag) && (!symbol || row.symbol === symbol))
  for (const tag of ['all', 'big', 'old', 'bigold', 'onvwap', 'ongex']) {
    console.log(`wall ${tag.padEnd(7)} vs near : ${compare(pick('wall', tag), pick('near', tag))}`)
  }
  console.log(`vwap with a wall vs bare : ${compare(pick('vwap', 'wall'), pick('vwap', 'bare'))}`)
  console.log(`gex  with a wall vs bare : ${compare(pick('gex', 'wall'), pick('gex', 'bare'))}`)
  for (const symbol of tickers) {
    console.log(`${symbol} wall all vs near : ${compare(pick('wall', 'all', symbol), pick('near', 'all', symbol))}`)
  }
})
