import { useCallback, useEffect, useMemo, useState } from 'react'
import { fetchCandles, fetchSnapshots, reasonOf } from './api.ts'
import { boundsOf, moved, sessionCandles, type ReplaySpeed, type SnapshotAt } from './replay.ts'
import { sessionKey } from './tickerData.ts'
import type { Candle } from './types.ts'
import { useAskEach } from './useAskEach.ts'

// How often the clock moves while it plays
const TICK_MS = 250
// The first trades and snapshot of a session come some 40 s after its open: at
// 1x a replay just started would look stuck
const FIRST_SPEED: ReplaySpeed = 15

/** What a replay has of a ticker's session: its 1-minute candles and its recorded snapshots. */
export type ReplayTicker = { minutes: Candle[]; snapshots: SnapshotAt[]; error: string | null }

/** What a chart shows a replay by. clock is 0 until the session's bounds are known: nothing of it yet. */
export type ChartReplay = {
  session: string
  clock: number
  end: number
  // By ticker, those loaded
  tickers: Record<string, ReplayTicker | undefined>
}

// clock null: at the session's start, whenever that is known
type State = { session: string; clock: number | null; playing: boolean; speed: ReplaySpeed }

/** The replay (spec 64) of the tickers on screen: its session, its clock and what each recorded. Not kept. */
export function useReplay(symbols: readonly string[], comebacks: number) {
  const [state, setState] = useState<State | null>(null)
  const [data, setData] = useState<Record<string, ReplayTicker>>({})
  const session = state?.session ?? null

  const keys = session === null ? [] : symbols.map((symbol) => sessionKey(symbol, session))
  useAskEach(keys, comebacks, (key, current) => {
    const [symbol, date] = JSON.parse(key) as [string, string]
    const keep = (ticker: ReplayTicker) => {
      if (current()) setData((before) => ({ ...before, [key]: ticker }))
    }
    Promise.all([fetchCandles(symbol, '1m', date), fetchSnapshots(symbol, date)]).then(
      ([{ candles }, snapshots]) => {
        const minutes = sessionCandles(candles, date)
        keep({ minutes, snapshots, error: minutes.length === 0 ? `${symbol}: no candles to replay` : null })
      },
      (failure: unknown) =>
        keep({ minutes: [], snapshots: [], error: `${symbol}: couldn't load the replay (${reasonOf(failure)})` }),
    )
  })

  const symbolsKey = JSON.stringify([...new Set(symbols)])
  const tickers = useMemo(() => {
    const found: Record<string, ReplayTicker | undefined> = {}
    if (session === null) return found
    for (const symbol of JSON.parse(symbolsKey) as string[]) found[symbol] = data[sessionKey(symbol, session)]
    return found
  }, [data, session, symbolsKey])
  const bounds = useMemo(() => boundsOf(Object.values(tickers).map((ticker) => ticker?.minutes ?? [])), [tickers])

  const clock = bounds === null ? 0 : moved(state?.clock ?? bounds.start, 0, bounds)
  const playing = state?.playing === true && bounds !== null && clock < bounds.end

  useEffect(() => {
    if (!playing) return
    let last = performance.now()
    const timer = setInterval(() => {
      const now = performance.now()
      const elapsed = (now - last) / 1000
      last = now
      setState((before) => {
        if (!before) return before
        const next = moved(before.clock ?? bounds.start, elapsed * before.speed, bounds)
        return { ...before, clock: next, playing: next < bounds.end }
      })
    }, TICK_MS)
    return () => clearInterval(timer)
  }, [playing, bounds])

  const enter = useCallback((session: string) => {
    setState((before) => ({ session, clock: null, playing: false, speed: before?.speed ?? FIRST_SPEED }))
  }, [])
  const exit = useCallback(() => {
    setState(null)
    setData({})
  }, [])
  // At the end, playing starts over
  const toggle = () =>
    setState((before) => {
      if (!before || !bounds) return before
      return clock >= bounds.end
        ? { ...before, clock: bounds.start, playing: true }
        : { ...before, playing: !before.playing }
    })
  const step = (seconds: number) =>
    setState((before) =>
      before && bounds ? { ...before, clock: moved(before.clock ?? bounds.start, seconds, bounds) } : before,
    )
  const seek = (time: number) =>
    setState((before) => (before && bounds ? { ...before, clock: moved(time, 0, bounds) } : before))
  const setSpeed = (speed: ReplaySpeed) => setState((before) => before && { ...before, speed })

  const whole = Math.floor(clock)
  const end = bounds?.end ?? 0
  const chart = useMemo<ChartReplay | null>(
    () => (session === null ? null : { session, clock: whole, end, tickers }),
    [session, whole, end, tickers],
  )
  const errors = Object.values(tickers).flatMap((ticker) => (ticker?.error ? [ticker.error] : []))

  return {
    // What the charts show it by; null while not replaying
    chart,
    bounds,
    clock: whole,
    playing,
    speed: state?.speed ?? FIRST_SPEED,
    // Tickers still loading their session
    loading: Object.values(tickers).some((ticker) => ticker === undefined),
    errors,
    enter,
    exit,
    toggle,
    step,
    seek,
    setSpeed,
  }
}
