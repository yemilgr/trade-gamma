// The page's watch of the alerts (spec 56, ADR 0023): each live price of a
// watched ticker against its levels. The rules are in alerts.ts.

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  alertGex,
  alerting,
  alertLevels,
  CandleLevels,
  Crossings,
  crossingText,
  sourceChart,
  watchedCharts,
  type AlertPrefs,
  type ShownChart,
} from './alerts.ts'
import { fetchMarketHours } from './api.ts'
import type { Drawing } from './drawings.ts'
import type { ChartConfig } from './layout.ts'
import type { LoadedState } from './loaded.ts'
import type { Hours } from './marketStatus.ts'
import type { TickersData } from './tickerData.ts'
import { dateET } from './time.ts'
import type { Candle } from './types.ts'
import type { ConnectionStatus } from './ws.ts'

type Args = {
  prefs: AlertPrefs
  // The backend's status as last heard
  status: ConnectionStatus | null
  // What the layout's charts show, by their place
  charts: readonly (ShownChart | undefined)[]
  // Their configs, by the same places
  configs: readonly ChartConfig[]
  // The candles on the chart at a place, the live ones too
  candlesOf: (index: number) => readonly Candle[]
  tickers: TickersData
  // The tickers whose GEX or liquidity is loaded
  loaded: LoadedState
  drawingsOf: Record<string, Drawing[]>
  // Hears each alert's text
  onAlert: (text: string) => void
}

/**
 * Returns onPrice, to be given each ticker's live price, and reset, after
 * which every level takes its side again (the machine slept).
 */
export function useAlerts({ prefs, status, charts, configs, candlesOf, tickers, loaded, drawingsOf, onAlert }: Args) {
  const [crossings] = useState(() => new Crossings())
  const [candleLevels] = useState(() => new CandleLevels())
  const watched = watchedCharts(charts)
  // IB's market hours of the ET date they were asked on; null until answered, when the fixed ones are used
  const market = useRef<{ date: string; hours: Hours | null }>({ date: '', hours: null })
  const askHours = useCallback((date: string) => {
    market.current = { date, hours: null }
    fetchMarketHours().then(
      (hours) => {
        market.current = { date, hours }
      },
      () => {},
    )
  }, [])

  const reset = useCallback(() => crossings.reset(), [crossings])
  // IB or the backend gone or back
  useEffect(() => {
    reset()
    if (status === 'active') askHours(dateET(new Date()))
  }, [status, reset, askHours])
  // A ticker no chart shows live any more is a new one when it's back
  const watchedKey = JSON.stringify(watched.map((chart) => chart.symbol))
  useEffect(() => crossings.keep(JSON.parse(watchedKey) as string[]), [crossings, watchedKey])

  const onPrice = (symbol: string, price: number) => {
    const now = Date.now()
    const today = dateET(new Date(now))
    if (status === 'active' && market.current.date !== today) askHours(today)
    // Outside the regular session nothing is remembered: its first price takes the sides
    if (!alerting(status, now, market.current.hours)) return reset()
    const source = sourceChart(watched, symbol)
    if (!source) return
    const { metric, orMinutes } = configs[source.index]
    const { latestSession } = charts[source.index]!
    const gex = alertGex(symbol, tickers[symbol]?.profile, metric, latestSession, loaded)
    const candle = candleLevels.of(prefs, source, orMinutes, () => candlesOf(source.index), now)
    const levels = alertLevels(prefs, { drawings: drawingsOf[symbol], gex, candle })
    const crossed = crossings.price(symbol, price, levels, now)
    if (crossed) onAlert(crossingText(crossed, now))
  }

  return { onPrice, reset }
}
