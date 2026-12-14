// The page's watch of the alerts (spec 56, ADR 0023): each live price of a
// watched ticker against its levels, its book's walls and its candle's RVOL.
// The rules are in alerts.ts.

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  alertGex,
  alerting,
  alertLevels,
  CandleLevels,
  Crossings,
  crossingSpeech,
  crossingText,
  RvolAlerts,
  rvolSpeech,
  rvolText,
  showsPremarket,
  sourceChart,
  WallChanges,
  wallSpeech,
  wallText,
  watchedCharts,
  type AlertPrefs,
  type ShownChart,
} from './alerts.ts'
import { fetchMarketHours } from './api.ts'
import type { Drawing } from './drawings.ts'
import type { OrMinutes } from './indicators.ts'
import type { ChartConfig } from './layout.ts'
import type { Interval } from './interval.ts'
import type { LoadedState } from './loaded.ts'
import type { Hours } from './marketStatus.ts'
import { sessionKey, type TickersData } from './tickerData.ts'
import { dateET } from './time.ts'
import type { BookSample, Candle } from './types.ts'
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
  // A ticker's book samples on the chart at a place, recorded plus live, drawn
  // or not; null if that chart shows another
  samplesOf: (index: number, symbol: string) => readonly BookSample[] | null
  // What was recorded of each ticker's session, by sessionKey
  recorded: Record<string, { samples: readonly BookSample[] } | undefined>
  tickers: TickersData
  // The tickers whose GEX or liquidity is loaded
  loaded: LoadedState
  drawingsOf: Record<string, Drawing[]>
  // The opening range's minutes of a source chart; those it is set to, if not given
  orMinutesOf?: (config: ChartConfig) => OrMinutes
  // Hears each alert's text, its ticker, a key that tells what happened and
  // what a voice says of it
  onAlert: (text: string, symbol: string, key: string, spoken: string) => void
}

/**
 * Returns onPrice, to be given each ticker's live price, onCandle, to be
 * told of each live candle once the charts have it, and reset, after which
 * everything takes its baseline again (the machine slept). The walls it looks
 * at itself, as the samples change.
 */
export function useAlerts({
  prefs,
  status,
  charts,
  configs,
  candlesOf,
  samplesOf,
  recorded,
  tickers,
  loaded,
  drawingsOf,
  orMinutesOf = (config) => config.orMinutes,
  onAlert,
}: Args) {
  const [crossings] = useState(() => new Crossings())
  const [candleLevels] = useState(() => new CandleLevels())
  const [wallChanges] = useState(() => new WallChanges())
  const [rvolAlerts] = useState(() => new RvolAlerts())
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

  const reset = useCallback(() => {
    crossings.reset()
    wallChanges.reset()
    rvolAlerts.reset()
  }, [crossings, wallChanges, rvolAlerts])
  // IB or the backend gone or back
  useEffect(() => {
    reset()
    if (status === 'active') askHours(dateET(new Date()))
  }, [status, reset, askHours])
  // A ticker no chart shows live any more is a new one when it's back
  const watchedKey = JSON.stringify(watched.map((chart) => chart.symbol))
  useEffect(() => {
    const symbols = JSON.parse(watchedKey) as string[]
    crossings.keep(symbols)
    wallChanges.keep(symbols)
    rvolAlerts.keep(symbols)
  }, [crossings, wallChanges, rvolAlerts, watchedKey])

  // Whether what comes of a ticker at now can alert. While it can't, nothing
  // of it is remembered: its first data after is the baseline
  const inSession = (symbol: string, now: number) => {
    const today = dateET(new Date(now))
    if (status === 'active' && market.current.date !== today) askHours(today)
    const premarket = () => {
      const source = prefs.premarket ? sourceChart(watched, symbol) : undefined
      return source !== undefined && showsPremarket(candlesOf(source.index), now)
    }
    if (alerting(status, now, market.current.hours, premarket)) return true
    crossings.forget(symbol)
    wallChanges.forget(symbol)
    rvolAlerts.forget(symbol)
    return false
  }

  // After each render: new samples are a new array, and WallChanges does nothing with the same
  useEffect(() => {
    // A switch off forgets, so that back on it takes its baseline
    if (!prefs.rvol) rvolAlerts.reset()
    if (!prefs.walls && !prefs.wallsGone) return wallChanges.reset()
    const now = Date.now()
    for (const symbol of new Set(watched.map((chart) => chart.symbol))) {
      if (!inSession(symbol, now)) continue
      const { index, interval } = sourceChart(watched, symbol)!
      // The daily chart draws no map
      if (interval === '1d') continue
      const samples = samplesOf(index, symbol)
      if (!samples) continue
      const { wallFloor, wallSeconds } = configs[index].liquidity
      const source = {
        samples,
        recorded: recorded[sessionKey(symbol, null)]?.samples,
        options: { floor: wallFloor, minSeconds: wallSeconds },
      }
      for (const wall of wallChanges.look(symbol, source, now)) {
        if (!(wall.gone ? prefs.wallsGone : prefs.walls)) continue
        onAlert(wallText(wall, now), symbol, `${wall.gone ? 'wallgone' : 'wall'}:${wall.price}`, wallSpeech(wall))
      }
    }
  })

  const onCandle = (symbol: string, interval: Interval) => {
    if (!prefs.rvol) return
    const now = Date.now()
    if (!inSession(symbol, now)) return
    const source = sourceChart(watched, symbol)
    if (source?.interval !== interval) return
    const value = rvolAlerts.look(symbol, interval, () => candlesOf(source.index), now)
    if (value !== null) onAlert(rvolText(symbol, value, interval, now), symbol, 'rvol', rvolSpeech(symbol, value, interval))
  }

  const onPrice = (symbol: string, price: number) => {
    const now = Date.now()
    if (!inSession(symbol, now)) return
    const source = sourceChart(watched, symbol)
    if (!source) return
    const { metric, gex: { composite } } = configs[source.index]
    const orMinutes = orMinutesOf(configs[source.index])
    const { latestSession } = charts[source.index]!
    const gex = alertGex(source, tickers[symbol]?.profile, metric, latestSession, loaded)
    const candle = candleLevels.of(prefs, source, orMinutes, () => candlesOf(source.index), now)
    const levels = alertLevels(prefs, { drawings: drawingsOf[symbol], gex: gex && { ...gex, composite }, candle })
    const crossed = crossings.price(symbol, price, levels, now)
    if (!crossed) return
    const levelKeys = crossed.levels.map((level) => level.key).join(',')
    const key = `cross:${crossed.direction}:${levelKeys}`
    onAlert(crossingText(crossed, now), symbol, key, crossingSpeech(crossed))
  }

  return { onPrice, onCandle, reset }
}
