// The test bench (spec 70, step 1): the page's setup detectors over the
// sessions a backend has recorded, each confirmed setup traded by S1-S4. It
// prints the figures per rule and keeps the run in the backend. No model.
// Run it with a backend up: `npm run bench -- QQQ SPY` (--help for the rest).

import { neededSnapshots, runSession, sessionWindows, type BenchSetup, type SessionData } from '../src/bench.ts'
import { listText, parseArgs, summaryText, USAGE } from '../src/benchText.ts'
import { regularCandles } from '../src/premarket.ts'
import { candleSession } from '../src/time.ts'
import type { BookSample, Candle, Profile } from '../src/types.ts'

async function call<T>(url: string, body?: unknown): Promise<T> {
  const response = await fetch(
    url,
    body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) },
  )
  if (!response.ok) throw new Error(`${url}: ${response.status} ${await response.text()}`)
  return response.json() as Promise<T>
}

type Recorded = { minutes: Candle[]; daily: Candle[]; history_sessions: number }

async function main() {
  if (process.argv.includes('--help')) return console.log(USAGE)
  const args = parseArgs(process.argv.slice(2), `http://127.0.0.1:${process.env.API_PORT ?? 8000}`)
  const api = <T>(path: string) => call<T>(`${args.url}/api${path}`)
  const { text: playbook } = await api<{ text: string }>('/companion/playbook')
  const tickers = args.tickers.length ? args.tickers : await api<string[]>('/bench/symbols')

  const setups: BenchSetup[] = []
  const sessions: string[] = []
  const missing: Record<string, string[]> = {}
  for (const symbol of tickers) {
    const name = encodeURIComponent(symbol)
    const recorded = await api<Recorded>(`/bench/candles/${name}`)
    const windows = sessionWindows(recorded.minutes, recorded.history_sessions).filter(
      ({ session }) => !args.sessions.length || args.sessions.includes(session),
    )
    for (const session of args.sessions) {
      if (!windows.some((one) => one.session === session)) console.log(`${symbol} ${session}: no candles recorded`)
    }
    for (const { session, candles } of windows) {
      const [snapshots, liquidity] = await Promise.all([
        api<{ id: number; ts: string }[]>(`/snapshots/${name}?date=${session}`),
        api<{ samples: BookSample[] }>(`/liquidity/${name}?date=${session}`),
      ])
      const at = snapshots.map(({ id, ts }) => ({ id, time: Date.parse(ts) / 1000 }))
      const profiles = new Map<number, Profile>()
      const minutes = regularCandles(candles.filter((candle) => candleSession(candle) === session))
      for (const id of neededSnapshots(minutes, at, args.interval)) {
        profiles.set(id, await api<Profile>(`/profile/${name}?snapshot=${id}`))
      }
      const data: SessionData = {
        symbol,
        session,
        candles,
        daily: recorded.daily,
        snapshots: at,
        profileOf: (id) => profiles.get(id) ?? null,
        samples: liquidity.samples,
      }
      const run = runSession(data, { params: args.params, exitMinute: args.exitMinute, interval: args.interval })
      // A session's walls take seconds of this thread: let it see the connections the backend closed
      // meanwhile, or the next request goes down a dead one
      await new Promise((done) => setTimeout(done, 0))
      setups.push(...run.setups)
      sessions.push(`${symbol} ${session}`)
      if (run.missing.length) missing[`${symbol} ${session}`] = run.missing
      process.stderr.write(`\r${symbol} ${session}: ${run.setups.length} signals   `)
    }
  }
  process.stderr.write('\r')
  if (!sessions.length) throw new Error('No recorded session to run')

  const variants = {
    ...args.params,
    ...(args.exitMinute === undefined ? {} : { exitMinute: args.exitMinute }),
    ...(args.interval === undefined ? {} : { interval: args.interval }),
  }
  const { id } = await call<{ id: number }>(`${args.url}/api/bench/runs`, {
    playbook,
    variants,
    engine: null,
    tickers,
    sessions,
    missing,
    setups,
  })

  if (args.list) console.log(`${listText(setups)}\n`)
  console.log(`Run ${id}: ${tickers.join(', ')}, ${sessions.length} sessions${Object.keys(variants).length ? `, ${JSON.stringify(variants)}` : ''}\n`)
  console.log(summaryText(setups))
  // How many sessions each thing was missing in
  const counts = new Map<string, number>()
  for (const found of Object.values(missing)) {
    for (const what of found) {
      const key = what.replace(/candles end at .*/, 'candles end early')
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
  }
  if (counts.size) {
    console.log(`\nMissing, of ${sessions.length} sessions`)
    for (const [what, count] of counts) console.log(`  ${what}: ${count}`)
  }
}

await main().catch((error: unknown) => {
  // fetch says why in the cause
  console.error(error instanceof Error ? `${error.message}${error.cause ? ` (${String(error.cause)})` : ''}` : error)
  process.exitCode = 1
})
