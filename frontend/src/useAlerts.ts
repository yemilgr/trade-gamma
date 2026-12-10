// The page's watch of the alerts (spec 56, ADR 0023): each live price of a
// watched ticker against its levels. The rules are in alerts.ts.

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  alerting,
  alertLevels,
  Crossings,
  crossingText,
  watchedCharts,
  type AlertPrefs,
  type ShownChart,
} from './alerts.ts'
import { fetchMarketHours } from './api.ts'
import type { Drawing } from './drawings.ts'
import type { Hours } from './marketStatus.ts'
import { dateET } from './time.ts'
import type { ConnectionStatus } from './ws.ts'

type Args = {
  prefs: AlertPrefs
  // The backend's status as last heard
  status: ConnectionStatus | null
  // What the layout's charts show, by their place
  charts: readonly (ShownChart | undefined)[]
  drawingsOf: Record<string, Drawing[]>
  // Hears each alert's text
  onAlert: (text: string) => void
}

/**
 * Returns onPrice, to be given each ticker's live price, and reset, after
 * which every level takes its side again (the machine slept).
 */
export function useAlerts({ prefs, status, charts, drawingsOf, onAlert }: Args) {
  const [crossings] = useState(() => new Crossings())
  const watched = watchedCharts(charts).map((chart) => chart.symbol)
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
  const watchedKey = JSON.stringify(watched)
  useEffect(() => crossings.keep(JSON.parse(watchedKey) as string[]), [crossings, watchedKey])

  const onPrice = (symbol: string, price: number) => {
    const now = Date.now()
    const today = dateET(new Date(now))
    if (status === 'active' && market.current.date !== today) askHours(today)
    // Outside the regular session nothing is remembered: its first price takes the sides
    if (!alerting(status, now, market.current.hours)) return reset()
    if (!watched.includes(symbol)) return
    const levels = alertLevels(prefs, { drawings: drawingsOf[symbol] })
    const crossed = crossings.price(symbol, price, levels, now)
    if (crossed) onAlert(crossingText(crossed, now))
  }

  return { onPrice, reset }
}
