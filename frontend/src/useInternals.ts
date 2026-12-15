import { useEffect, useMemo, useState } from 'react'
import { fetchInternals } from './api.ts'
import type { MisMarket } from './internals.ts'
import { InternalsFeed, type InternalsSource } from './internalsFeed.ts'
import { PastInternals } from './pastInternals.ts'
import { ReplayInternals } from './replayInternals.ts'

/** Where the charts draw the Market Internals Score from, by what each one shows. */
export type PageInternals = {
  // The live view's
  live: InternalsFeed
  past: PastInternals
  // The replay's, at its clock
  replay: ReplayInternals
}

// How often the sessions shown look at whether they have to be asked for again
const LOOK_MS = 5000

/**
 * The market internals of the page (spec 65), scored for market, which every
 * chart with the MIS on draws. The live view's session is asked for once
 * `live` (some chart draws it), and each of the past ones drawn (dates, the
 * replay's among them) once; all of them again each time token changes (the
 * backend, or IB, back: what was missed isn't sent again), and by themselves
 * if they fail or something is amiss (InternalsFeed.look), and they're let go
 * of once no chart draws them. The page hands the live one each `internals`
 * message. It never changes, nor re-renders the page: who draws it subscribes
 * to it.
 */
export function useInternals(
  { live, past }: { live: boolean; past: readonly string[] },
  replay: { session: string; clock: number } | null,
  market: MisMarket,
  token: string,
): PageInternals {
  const [internals] = useState<PageInternals>(() => ({
    live: new InternalsFeed(() => fetchInternals()),
    past: new PastInternals(fetchInternals),
    replay: new ReplayInternals(),
  }))
  useEffect(() => {
    internals.live.setMarket(market)
    internals.past.setMarket(market)
  }, [internals, market])
  useEffect(() => {
    if (live) internals.live.load()
  }, [internals, live, token])
  useEffect(() => {
    if (live) return () => internals.live.stop()
  }, [internals, live])

  const dates = [...new Set(past)].sort().join(' ')
  useEffect(() => internals.past.show(dates === '' ? [] : dates.split(' '), token), [internals, dates, token])

  const wanted = live || dates !== ''
  useEffect(() => {
    if (!wanted) return
    const timer = window.setInterval(() => {
      internals.live.look()
      internals.past.look()
    }, LOOK_MS)
    return () => window.clearInterval(timer)
  }, [internals, wanted])

  // After the charts' effects, the candles the clock adds among them: a
  // minute's point needs its candle on the chart
  const session = replay?.session ?? null
  const replayed = useMemo<InternalsSource | null>(
    () => (session === null ? null : internals.past.of(session)),
    [internals, session],
  )
  const clock = replay?.clock ?? 0
  useEffect(() => internals.replay.show(replayed, clock), [internals, replayed, clock])
  return internals
}
