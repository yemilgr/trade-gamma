// The companion panel's setups (spec 70, ADR 0029), which cards are
// invalidated, each card's state and which entries no detector confirmed: the
// detectors run over each ticker's source chart, asking no model, in the replay
// at its clock. With the companion on they run with the panel closed too, and
// what they confirm wakes it, as does an invalidation of what a holding was
// taken from, never in the replay. They are
// worked out again from the session's first candle each time, with the GEX
// that was recorded by each candle's close, so a reload says the same.

import { useEffect, useRef, useState } from 'react'
import { alertDay, type ShownChart } from './alerts.ts'
import { fetchProfile, fetchSnapshots } from './api.ts'
import { cardStates, invalidationWakes, type CardState, type StateFacts } from './cardStates.ts'
import type { Card } from './companion.ts'
import { rangeOf, type Happened } from './companionEvents.ts'
import { detect, hasConfirmation, liveWalls, type Detection } from './detectors.ts'
import type { Drawing } from './drawings.ts'
import type { FillMark } from './fillMarks.ts'
import { atr } from './indicators.ts'
import type { Interval } from './interval.ts'
import type { ChartConfig } from './layout.ts'
import { snapshotAt, type SnapshotAt } from './replay.ts'
import { detectorCharts, detectorContext, invalidatedCards, setupLines, type TickerSetups } from './setupPanel.ts'
import { setupWakes, unconfirmedEntry } from './setupWakes.ts'
import { setupOf, type JournalTrade, type TakenCard, type TradeSetup } from './tradeJournal.ts'
import { candleEnd, candleSession } from './time.ts'
import type { TickersData } from './tickerData.ts'
import type { AccountMessage, BookSample, Candle, Profile, TrailRow } from './types.ts'
import type { ChartReplay } from './useReplay.ts'

// How often the candles are looked at
const LOOK_MS = 1000

type Args = {
  // Whether the panel is on screen: with it closed and the companion off,
  // nothing is worked out
  open: boolean
  // When the companion was switched on (Unix seconds); null while off
  since: number | null
  onWakes: (happened: readonly Happened[]) => void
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
  trails: readonly TrailRow[]
  tickers: TickersData
  // The trades of today whose setup nobody has looked at (spec 77): worked out
  // with the panel closed and the companion off too
  unchecked: readonly JournalTrade[]
  // All of them
  trades: readonly JournalTrade[]
  onTradeSetup: (id: string, setup: TradeSetup) => void
}

type Found = {
  setups: TickerSetups[]
  invalidated: ReadonlyMap<string, number>
  // Each recommendation card's state, by its id
  states: ReadonlyMap<string, CardState>
  // The ids of the entry cards no detector confirmed
  unconfirmed: ReadonlySet<string>
}

export function useSetups(args: Args): Found {
  const latest = useRef(args)
  useEffect(() => {
    latest.current = args
  })
  const [shown, setShown] = useState<TickerSetups[]>([])
  const [invalidated, setInvalidated] = useState<ReadonlyMap<string, number>>(new Map())
  const [states, setStates] = useState<ReadonlyMap<string, CardState>>(new Map())
  const [unconfirmed, setUnconfirmed] = useState<ReadonlySet<string>>(new Set())
  // What was asked of the backend: each session's snapshots, and each profile (null: it failed)
  const [cache] = useState(() => ({
    snapshots: new Map<string, { at: number; found: SnapshotAt[] | null }>(),
    profiles: new Map<string, Profile | null | 'asked'>(),
    last: new Map<string, TickerSetups>(),
    // Each ticker's walls, by instant
    walls: new Map<string, Map<string, number[]>>(),
    // Whether each entry card is unconfirmed, as last worked out
    marks: new Map<string, boolean>(),
  }))

  const watching = args.open || args.since !== null
  const working = watching || args.unchecked.length > 0
  useEffect(() => {
    if (!working) return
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
      // The entries taken, for the journal's trades
      const taken: TakenCard[] = []
      // Not while replaying: the states stay as they were live
      if (!replay) {
        const { fills, account, trails, tickers } = latest.current
        const sources = detectorCharts(charts, false)
        const sourceOf = (symbol: string) => sources.find((chart) => chart.symbol === symbol)
        const facts: StateFacts = {
          now: now * 1000,
          fills,
          account,
          trails,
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
        }
        const { since, onWakes } = latest.current
        if (since !== null) onWakes(invalidationWakes(cards, facts, since))
        const worked = cardStates(cards, facts)
        for (const card of cards) {
          if (card.kind !== 'recommendation' || worked.get(card.id) !== 'taken') continue
          const { symbol, rule, action, time } = card
          taken.push({ symbol, rule, direction: action === 'Open Long' ? 'long' : 'short', time: Math.floor(time / 1000) })
        }
        setStates((before) => (JSON.stringify([...before]) === JSON.stringify([...worked]) ? before : worked))
      }
      // The cards are of today's live prices, so a replay says nothing of them
      // With no result of the detectors, what was last said of a card stands
      const mark = (symbol: string, detection: Detection, chart: readonly Candle[], interval: Interval) => {
        if (replay) return
        for (const card of cards) {
          if (card.kind !== 'recommendation' || card.symbol !== symbol) continue
          const without = unconfirmedEntry(card, detection, chart, interval)
          if (without !== null) cache.marks.set(card.id, without)
        }
      }
      // With nobody looking at the setups, only those of the trades to check
      const { open, since: watchingSince, unchecked } = latest.current
      const wanted = (symbol: string) =>
        open || watchingSince !== null || unchecked.some((trade) => trade.underlying === symbol)
      const found = detectorCharts(charts, replay !== null).filter(({ symbol }) => wanted(symbol)).map(({ index, symbol, interval }): TickerSetups => {
        if (!hasConfirmation(interval)) return setupLines(symbol, null)
        const loading = cache.last.get(symbol) ?? { symbol, regime: null, lines: ['Loading…'] }
        const candles = candlesOf(index)
        const newest = candles.at(-1)
        // Live, a chart whose candles stop at an earlier day has nothing of today's
        const session = replay ? replay.session : alertDay(symbol, now * 1000)
        if (!newest || candleSession(newest) !== session) {
          return { symbol, regime: null, lines: ['No candles of the session yet'] }
        }
        const daily = atr(dailyOf(index), candles)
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
          atr: daily,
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
        if (detection) {
          mark(symbol, detection, candles, interval)
          const { since, onWakes } = latest.current
          if (!replay && since !== null) onWakes(setupWakes(symbol, detection, candles, interval, since, now))
          // Judged once the chart has the candle of the entry, and the ATR the setups are measured by
          if (!replay && daily !== null) {
            for (const trade of unchecked) {
              if (trade.underlying !== symbol || candleEnd(newest.time, interval) < trade.opened) continue
              latest.current.onTradeSetup(trade.id, setupOf(trade, detection.signals, taken, latest.current.trades))
            }
          }
        }
        const lines = setupLines(symbol, detection)
        cache.last.set(symbol, lines)
        return lines
      })
      setShown((before) => (JSON.stringify(before) === JSON.stringify(found) ? before : found))
      const marked = [...cache.marks].flatMap(([id, without]) => (without ? [id] : []))
      setUnconfirmed((before) => (marked.join() === [...before].join() ? before : new Set(marked)))
    }

    look()
    const timer = window.setInterval(look, LOOK_MS)
    return () => window.clearInterval(timer)
  }, [working, cache])

  // Another replay or none: what was last said of a ticker is of another day
  const session = args.replay?.session ?? null
  useEffect(
    () => () => {
      cache.last.clear()
      cache.walls.clear()
    },
    [session, cache],
  )

  return { setups: shown, invalidated, states, unconfirmed }
}
