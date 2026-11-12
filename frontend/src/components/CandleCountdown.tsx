import { useEffect, useState } from 'react'
import { intervalSeconds, type Interval } from '../interval.ts'
import { minutesSeconds, secondsLeftInCandle } from '../time.ts'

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

/** `03:12`: what's left of the candle in progress, by its start in Unix seconds; none without one. */
export function useCandleCountdown(start: number | null, interval: Interval): string | null {
  const now = useNow()
  if (start === null) return null
  return minutesSeconds(secondsLeftInCandle(start, intervalSeconds(interval), now))
}
