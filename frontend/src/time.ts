// Times on the chart are in ET, the exchange's time zone, whatever the browser's
import type { Interval } from './types.ts'

const ET = 'America/New_York'

const INTERVAL_SECONDS: Record<Interval, number> = { '1m': 60, '5m': 300, '15m': 900 }

const clock = new Intl.DateTimeFormat('en-US', {
  timeZone: ET,
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})

const hoursMinutes = new Intl.DateTimeFormat('es-ES', {
  timeZone: ET,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

const dayMonth = new Intl.DateTimeFormat('es-ES', { timeZone: ET, day: 'numeric', month: 'short' })

const dayTime = new Intl.DateTimeFormat('es-ES', {
  timeZone: ET,
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})

const isoDate = new Intl.DateTimeFormat('en-CA', { timeZone: ET })

/** 2026-10-22: the date in ET, which is the session's when it's regular hours */
export function dateET(now: Date): string {
  return isoDate.format(now)
}

function secondsSinceMidnightET(now: Date): number {
  const parts = Object.fromEntries(clock.formatToParts(now).map((part) => [part.type, part.value]))
  return Number(parts.hour) * 3600 + Number(parts.minute) * 60 + Number(parts.second)
}

/** Seconds until the candle in progress closes: 0 at the very second it does. */
export function secondsLeftInCandle(interval: Interval, now: Date): number {
  const length = INTERVAL_SECONDS[interval]
  return (length - (secondsSinceMidnightET(now) % length)) % length
}

/** 03:12 */
export function minutesSeconds(seconds: number): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(Math.floor(seconds / 60))}:${pad(seconds % 60)}`
}

/** 15:55, in ET, for a time in Unix seconds */
export function timeET(unixSeconds: number): string {
  return hoursMinutes.format(unixSeconds * 1000)
}

/** 22 oct, in ET, for a time in Unix seconds */
export function dayET(unixSeconds: number): string {
  return dayMonth.format(unixSeconds * 1000)
}

/** 24 oct, 15:44:12, in ET, for an ISO-8601 time */
export function dayTimeET(iso: string): string {
  return dayTime.format(Date.parse(iso))
}
