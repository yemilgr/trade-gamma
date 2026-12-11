// The page's asking of the companion (spec 57): the active chart's ticker,
// briefed from its source chart, and the day's cards, in memory. The briefing
// and its rules are in companion.ts.

import { useEffect, useRef, useState } from 'react'
import { sourceChart, watchedCharts, type ShownChart } from './alerts.ts'
import { analyzeBriefing, fetchMarketHours, reasonOf } from './api.ts'
import { analyzeRefusal, buildBriefing, cardsOf, todaysCards, type Card } from './companion.ts'
import type { Drawing } from './drawings.ts'
import type { ChartConfig } from './layout.ts'
import type { LoadedState } from './loaded.ts'
import type { TickersData } from './tickerData.ts'
import type { BookSample, Candle } from './types.ts'
import type { ConnectionStatus } from './ws.ts'

type Args = {
  // The backend's status as last heard
  status: ConnectionStatus | null
  // What the layout's charts show and their configs, by their place, and the active one's
  charts: readonly (ShownChart | undefined)[]
  configs: readonly ChartConfig[]
  active: number
  candlesOf: (index: number) => readonly Candle[]
  samplesOf: (index: number, symbol: string) => readonly BookSample[] | null
  tickers: TickersData
  loaded: LoadedState
  drawingsOf: Record<string, Drawing[]>
}

export function useCompanion({
  status,
  charts,
  configs,
  active,
  candlesOf,
  samplesOf,
  tickers,
  loaded,
  drawingsOf,
}: Args) {
  // Off each time the app opens, so nothing is spent without asking
  const [on, setOn] = useState(false)
  // The ticker being analyzed
  const [asking, setAsking] = useState<string | null>(null)
  const busy = useRef(false)
  const [error, setError] = useState<string | null>(null)
  const [cards, setCards] = useState<Card[]>([])
  // Yesterday's go, with the app left open overnight
  useEffect(() => {
    const timer = window.setInterval(() => {
      setCards((before) => {
        const today = todaysCards(before, Date.now())
        return today.length === before.length ? before : today
      })
    }, 60_000)
    return () => window.clearInterval(timer)
  }, [])

  const shown = charts[active]?.shownSymbol ?? null
  const symbol = shown !== null && sourceChart(watchedCharts(charts), shown) ? shown : null

  const analyzeNow = async () => {
    if (!on || busy.current) return
    busy.current = true
    setError(null)
    try {
      const hours = await fetchMarketHours().catch(() => null)
      const now = Date.now()
      const source = symbol === null ? undefined : sourceChart(watchedCharts(charts), symbol)
      const refusal = analyzeRefusal({ hasSource: source !== undefined, status, hours, now })
      if (refusal || !source || symbol === null) return setError(refusal)
      const config = configs[source.index]
      const briefing = buildBriefing(
        {
          symbol,
          interval: source.interval,
          candles: candlesOf(source.index),
          price: tickers[symbol]?.spot ?? null,
          orShown: config.indicators.openingRange,
          orMinutes: config.orMinutes,
          profile: tickers[symbol]?.profile ?? null,
          metric: config.metric,
          latestSession: charts[source.index]!.latestSession,
          loaded,
          samples: samplesOf(source.index, symbol),
          wallOptions: { floor: config.liquidity.wallFloor, minSeconds: config.liquidity.wallSeconds },
          drawings: drawingsOf[symbol],
          previous: todaysCards(cards, now),
        },
        now,
      )
      if (briefing.price === null) return setError(`No price of ${symbol} yet`)
      setAsking(symbol)
      const { recommendations } = await analyzeBriefing(briefing)
      const added = cardsOf(symbol, briefing.price, Date.now(), recommendations)
      setCards((before) => todaysCards([...added, ...before], Date.now()))
    } catch (failure) {
      setError(reasonOf(failure))
    } finally {
      busy.current = false
      setAsking(null)
    }
  }

  return { on, setOn, symbol, asking, error, cards, analyzeNow }
}
