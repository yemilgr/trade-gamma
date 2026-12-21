// The companion panel's setups (spec 70, ADR 0029), which cards are
// invalidated and each card's state: the detectors run over each ticker's source chart, asking no
// model, in the replay at its clock. They are
// worked out again from the session's first candle each time, with the GEX
// that was recorded by each candle's close, so a reload says the same.

import { useEffect, useRef, useState } from 'react'
import { alertDay, type ShownChart } from './alerts.ts'
import { fetchProfile, fetchSnapshots } from './api.ts'
import { cardStates, type CardState } from './cardStates.ts'
import type { Card } from './companion.ts'
import { rangeOf } from './companionEvents.ts'
import { detect, hasConfirmation, liveWalls } from './detectors.ts'
import type { Drawing } from './drawings.ts'
import type { FillMark } from './fillMarks.ts'
import { atr } from './indicators.ts'
import type { ChartConfig } from './layout.ts'
import { snapshotAt, type SnapshotAt } from './replay.ts'
import { detectorCharts, detectorContext, invalidatedCards, setupLines, type TickerSetups } from './setupPanel.ts'
import { candleSession } from './time.ts'
import type { TickersData } from './tickerData.ts'
import type { AccountMessage, BookSample, Candle, Profile } from './types.ts'
import type { ChartReplay } from './useReplay.ts'

// How often the candles are looked at
const LOOK_MS = 1000

type Args = {
  // Whether the panel is on screen: nothing is worked out otherwise
  open: boolean
  charts: readonly (ShownChart | undefined)[]
  configs: readonly ChartConfig[]
  candlesOf: (index: number) => readonly Candle[]
  dailyOf: (index: number) => readonly Candle[]
  samplesOf: (index: number, symbol: string) => readonly BookSample[] | null
  drawingsOf: Record<string, Drawing[]>
  replay: ChartReplay | null
  // The companion's, the day's
  cards: readonly Card[]
  // What their states are told from
  fills: readonly FillMark[]
  account: AccountMessage | null
  tickers: TickersData
}

type Found = {
  setups: TickerSetups[]
  invalidated: ReadonlyMap<string, number>
  // Each recommendation card's state, by its id
  states: ReadonlyMap<string, CardState>
}

export function useSetups(args: Args): Found {
  const latest = useRef(args)
  useEffect(() => {
    latest.current = args
  })
  const [shown, setShown] = useState<TickerSetups[]>([])
  const [invalidated, setInvalidated] = useState<ReadonlyMap<string, number>>(new Map())
  const [states, setStates] = useState<ReadonlyMap<string, CardState>>(new Map())
  // What was asked of the backend: each session's snapshots, and each profile (null: it failed)
  const [cache] = useState(() => ({
    snapshots: new Map<string, { at: number; found: SnapshotAt[] | null }>(),
    profiles: new Map<string, Profile | null | 'asked'>(),
    last: new Map<string, TickerSetups>(),
    // Each ticker's walls, by instant
    walls: new Map<string, Map<string, number[]>>(),
  }))

  const { open } = args
  useEffect(() => {
    if (!open) return
    // The session's snapshots, null until the first answer
    const snapshotsOf = (symbol: string, session: string): SnapshotAt[] | null => {
      const key = `${symbol} ${session}`
      const kept = cache.snapshots.get(key)
      // Again at each new minute, where the candles close
      if (!kept || Math.floor(kept.at / 60_000) !== Math.floor(Date.now() / 60_000)) {
        const asked = { at: Date.now(), found: kept?.found ?? null }
        cache.snapshots.set(key, asked)
        fetchSnapshots(symbol, session).then(
          (found) => {
            asked.found = found
          },
          () => {
            asked.found ??= []
          },
        )
      }
      return cache.snapshots.get(key)!.found
    }
    const profileOf = (symbol: string, id: number) => {
      const key = `${symbol} ${id}`
      const kept = cache.profiles.get(key)
      if (kept !== undefined) return kept
      cache.profiles.set(key, 'asked')
      fetchProfile(symbol, id).then(
        (profile) => cache.profiles.set(key, profile),
        () => cache.profiles.set(key, null),
      )
      return 'asked'
    }

    const look = () => {
      const { charts, configs, candlesOf, dailyOf, samplesOf, drawingsOf, replay, cards } = latest.current
      const now = replay ? replay.clock : Date.now() / 1000
      // The cards are of today's live prices, which a replay's candles are not
      const invalidations = replay ? new Map<string, number>() : invalidatedCards(cards, charts, candlesOf, now)
      setInvalidated((before) =>
        JSON.stringify([...before]) === JSON.stringify([...invalidations]) ? before : invalidations,
      )
      // Not while replaying: the states stay as they were live
      if (!replay) {
        const { fills, account, tickers } = latest.current
        const sources = detectorCharts(charts, false)
        const sourceOf = (symbol: string) => sources.find((chart) => chart.symbol === symbol)
        const worked = cardStates(cards, {
          now: now * 1000,
          fills,
          account,
          candlesOf: (symbol) => {
            const source = sourceOf(symbol)
            return source ? { candles: candlesOf(source.index), interval: source.interval } : null
          },
          atr: (symbol) => {
            const source = sourceOf(symbol)
            return source ? atr(dailyOf(source.index), candlesOf(source.index)) : null
          },
          price: (symbol) => tickers[symbol]?.spot ?? null,
          invalidated: invalidations,
        })
        setStates((before) => (JSON.stringify([...before]) === JSON.stringify([...worked]) ? before : worked))
      }
      const found = detectorCharts(charts, replay !== null).map(({ index, symbol, interval }): TickerSetups => {
        if (!hasConfirmation(interval)) return setupLines(symbol, null)
        const loading = cache.last.get(symbol) ?? { symbol, regime: null, lines: ['Loading…'] }
        const candles = candlesOf(index)
        const newest = candles.at(-1)
        // Live, a chart whose candles stop at an earlier day has nothing of today's
        const session = replay ? replay.session : alertDay(symbol, now * 1000)
        if (!newest || candleSession(newest) !== session) {
          return { symbol, regime: null, lines: ['No candles of the session yet'] }
        }
        const snapshots = replay ? (replay.tickers[symbol]?.snapshots ?? null) : snapshotsOf(symbol, session)
        if (!snapshots) return loading
        const config = configs[index]
        const samples = samplesOf(index, symbol) ?? []
        const { wallFloor, wallSeconds } = config.liquidity
        const worked = cache.walls.get(symbol) ?? new Map<string, number[]>()
        cache.walls.set(symbol, worked)
        const wallsAt = liveWalls(samples, { floor: wallFloor, minSeconds: wallSeconds }, worked)
        let pending = false
        const detection = detect({
          candles,
          interval,
          now,
          atr: atr(dailyOf(index), candles),
          orMinutes: rangeOf(config),
          contextAt: (time) => {
            const snapshot = snapshotAt(snapshots, time)
            const profile = snapshot && profileOf(symbol, snapshot.id)
            if (profile === 'asked') pending = true
            return detectorContext(
              profile === 'asked' ? null : profile,
              config.metric,
              wallsAt(time),
              drawingsOf[symbol],
            )
          },
        })
        if (pending) return loading
        const lines = setupLines(symbol, detection)
        cache.last.set(symbol, lines)
        return lines
      })
      setShown((before) => (JSON.stringify(before) === JSON.stringify(found) ? before : found))
    }

    look()
    const timer = window.setInterval(look, LOOK_MS)
    return () => window.clearInterval(timer)
  }, [open, cache])

  // Another replay or none: what was last said of a ticker is of another day
  const session = args.replay?.session ?? null
  useEffect(
    () => () => {
      cache.last.clear()
      cache.walls.clear()
    },
    [session, cache],
  )

  return { setups: shown, invalidated, states }
}
