import { useEffect, useRef, useState } from 'react'
import { ApiError, fetchCandles } from './api.ts'
import { GexChart, type GexChartHandle } from './chart/GexChart.tsx'
import { TopBar } from './components/TopBar.tsx'
import type { Candle, Interval, SpotMessage } from './types.ts'
import { useBackendSocket, type Subscription } from './ws.ts'

// A ticker and interval whose candles loaded
type Loaded = Subscription & { candles: Candle[] }

function loadError(symbol: string, error: unknown): string {
  if (error instanceof ApiError && error.status === 404) {
    return `${symbol}: ticker desconocido (ni acción ni ETF en IB)`
  }
  return `${symbol}: no se pudieron cargar las velas (${error instanceof Error ? error.message : error})`
}

function App() {
  // What was asked for, and what the chart shows: the last one that loaded
  const [requested, setRequested] = useState<Subscription>({ symbol: 'SPY', interval: '5m' })
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [spotMessage, setSpotMessage] = useState<SpotMessage | null>(null)
  const chartRef = useRef<GexChartHandle>(null)

  useEffect(() => {
    let current = true
    fetchCandles(requested.symbol, requested.interval).then(
      (candles) => {
        if (!current) return
        setLoaded({ ...requested, candles })
        setError(null)
      },
      (failure: unknown) => {
        if (current) setError(loadError(requested.symbol, failure))
      },
    )
    return () => {
      current = false
    }
  }, [requested])

  // Messages for another ticker or interval are from before the last change
  const status = useBackendSocket(loaded, (message) => {
    if (message.type === 'spot') {
      setSpotMessage(message)
    } else if (message.symbol === loaded?.symbol && message.interval === loaded.interval) {
      chartRef.current?.updateCandle(message.bar)
    }
  })
  const spot = loaded && spotMessage?.symbol === loaded.symbol ? spotMessage.price : null

  return (
    <div className="app">
      <TopBar
        defaultSymbol={requested.symbol}
        interval={requested.interval}
        error={error}
        status={status}
        onSymbol={(symbol) => setRequested({ symbol, interval: requested.interval })}
        onInterval={(interval: Interval) =>
          setRequested({ symbol: loaded?.symbol ?? requested.symbol, interval })
        }
      />
      <main className="chart-area">
        {loaded && (
          <GexChart
            ref={chartRef}
            symbol={loaded.symbol}
            interval={loaded.interval}
            candles={loaded.candles}
            spot={spot}
          />
        )}
      </main>
    </div>
  )
}

export default App
