import { useEffect, useState } from 'react'
import { minutesSeconds, secondsLeftInCandle } from '../time.ts'
import type { Interval } from '../interval.ts'

/** The time now, updated at the start of each second. */
function useNow(): Date {
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    let timer = 0
    const tickNextSecond = () => {
      timer = window.setTimeout(() => {
        setNow(new Date())
        tickNextSecond()
      }, 1000 - (Date.now() % 1000))
    }
    tickNextSecond()
    return () => window.clearTimeout(timer)
  }, [])

  return now
}

/** vela 5m · 03:12: what's left of the candle in progress. */
export function CandleCountdown({ interval }: { interval: Interval }) {
  const now = useNow()

  return (
    <div className="candle-countdown">
      vela {interval} · {minutesSeconds(secondsLeftInCandle(interval, now))}
    </div>
  )
}
