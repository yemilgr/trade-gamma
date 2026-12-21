// The test bench (spec 70, step 1): the page's setup detectors over the
// sessions a backend has recorded, each confirmed setup traded by S1-S4. It
// prints the figures per rule and keeps the run in the backend. No model,
// unless --sample: then the model is asked about a sample of them, each a call
// on the user's Claude subscription. Run it with a backend up: `npm run bench -- QQQ SPY` (--help for the rest).

import { neededSnapshots, runSession, sessionWindows, type BenchSetup, type ChartInterval } from '../src/bench.ts'
import { benchQuestion, sampleSetups, type BriefedData } from '../src/benchSample.ts'
import { judgedText, listText, parseArgs, summaryText, USAGE, type Judged } from '../src/benchText.ts'
import type { Signal } from '../src/detectors.ts'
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

type Reply = { answer: { accept: boolean | null } | null; paused: string | null }

/** A setup of the run, and what is needed to ask about it later. */
type Found = { setup: BenchSetup; signal: Signal; index: number; load: () => Promise<BriefedData> }

type Recorded = { minutes: Candle[]; daily: Candle[]; history_sessions: number }

async function main() {
  if (process.argv.includes('--help')) return console.log(USAGE)
  const args = parseArgs(process.argv.slice(2), `http://127.0.0.1:${process.env.API_PORT ?? 8000}`)
  const api = <T>(path: string) => call<T>(`${args.url}/api${path}`)
  const { text: playbook } = await api<{ text: string }>('/companion/playbook')
  const tickers = args.tickers.length ? args.tickers : await api<string[]>('/bench/symbols')

  const found: Found[] = []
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
      const load = async (): Promise<BriefedData> => {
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
        return {
          symbol,
          session,
          candles,
          daily: recorded.daily,
          snapshots: at,
          profileOf: (id) => profiles.get(id) ?? null,
          samples: liquidity.samples,
        }
      }
      const run = runSession(await load(), { params: args.params, exitMinute: args.exitMinute, interval: args.interval })
      // A session's walls take seconds of this thread: let it see the connections the backend closed
      // meanwhile, or the next request goes down a dead one
      await new Promise((done) => setTimeout(done, 0))
      found.push(...run.setups.map((setup, i) => ({ setup, signal: run.signals[i], index: found.length + i, load })))
      sessions.push(`${symbol} ${session}`)
      if (run.missing.length) missing[`${symbol} ${session}`] = run.missing
      process.stderr.write(`\r${symbol} ${session}: ${run.setups.length} signals   `)
    }
  }
  process.stderr.write('\r')
  if (!sessions.length) throw new Error('No recorded session to run')

  const setups = found.map((one) => one.setup)
  const variants = {
    ...args.params,
    ...(args.exitMinute === undefined ? {} : { exitMinute: args.exitMinute }),
    ...(args.interval === undefined ? {} : { interval: args.interval }),
  }
  const { id, setups: ids } = await call<{ id: number; setups: number[] }>(`${args.url}/api/bench/runs`, {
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
  if (args.sample !== undefined) await ask(args.url, sampleSetups(found, (one) => one.setup, args.sample), ids, args.interval)
}

/** Asks the model about each sampled setup, until a limit holds or a call fails; what was answered is kept either way. */
async function ask(url: string, sample: readonly Found[], ids: readonly number[], interval: ChartInterval | undefined) {
  console.log(`\nAsking the model about ${sample.length} setups, each a call on your Claude subscription`)
  const judged: Judged[] = []
  // The session loaded last, by what loads it
  const loaded = new Map<Found['load'], BriefedData>()
  try {
    for (const { setup, signal, index, load } of sample) {
      // The sample is in time order: a session's setups mostly come together
      const data = loaded.get(load) ?? (await load())
      loaded.clear()
      loaded.set(load, data)
      const question = benchQuestion(data, signal, interval)
      const { answer, paused } = await call<Reply>(`${url}/api/bench/setups/${ids[index]}/judge`, question)
      if (!answer) {
        console.log(`\nStopped: ${paused}`)
        break
      }
      judged.push({ setup, accept: answer.accept })
      process.stderr.write(`\r${judged.length} of ${sample.length}   `)
    }
  } finally {
    process.stderr.write('\r')
    console.log(`\nThe sample: ${judged.length} of ${sample.length} asked\n`)
    console.log(judgedText(judged))
  }
}

await main().catch((error: unknown) => {
  // fetch says why in the cause
  console.error(error instanceof Error ? `${error.message}${error.cause ? ` (${String(error.cause)})` : ''}` : error)
  process.exitCode = 1
})
