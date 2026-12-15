// Times on the chart are in ET, the exchange's time zone, whatever the browser's
import { intervalSeconds, type Interval } from './interval.ts'

const ET = 'America/New_York'

const clock = new Intl.DateTimeFormat('en-US', {
  timeZone: ET,
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})

const hoursMinutes = new Intl.DateTimeFormat('en-US', {
  timeZone: ET,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

const dayMonth = new Intl.DateTimeFormat('en-US', { timeZone: ET, day: 'numeric', month: 'short' })

const dayTime = new Intl.DateTimeFormat('en-US', {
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

/**
 * How many candles at the end, by their times in Unix seconds, are of the
 * last one's session: those of the same date in ET.
 */
export function lastSessionLength(times: readonly number[]): number {
  if (!times.length) return 0
  const last = dateET(new Date(times.at(-1)! * 1000))
  let start = times.length - 1
  while (start > 0 && dateET(new Date(times[start - 1] * 1000)) === last) start--
  return times.length - start
}

/**
 * Whether candles, by their times in Unix seconds, are daily: the last two
 * start a day or more apart (an intraday session's overnight gap is 20 hours
 * at most, a day's candle opens 24 hours after the one before it).
 */
export function isDaily(times: readonly number[]): boolean {
  return times.length > 1 && times.at(-1)! - times.at(-2)! >= 23 * 3600
}

/**
 * The indexes of the candles, by their times in Unix seconds, that open a
 * session after another: the first of each date in ET but the first's.
 */
export function sessionStarts(times: readonly number[]): number[] {
  const dates = times.map((time) => dateET(new Date(time * 1000)))
  return dates.flatMap((date, index) => (index > 0 && date !== dates[index - 1] ? [index] : []))
}

/**
 * Whether a new candle, by its time in Unix seconds, opens another session
 * than the last one's (none: the first): a date in ET of its own.
 */
export function opensSession(last: number | undefined, time: number): boolean {
  return last === undefined || dateET(new Date(last * 1000)) !== dateET(new Date(time * 1000))
}

function secondsSinceMidnightET(now: Date): number {
  const parts = Object.fromEntries(clock.formatToParts(now).map((part) => [part.type, part.value]))
  return Number(parts.hour) * 3600 + Number(parts.minute) * 60 + Number(parts.second)
}

// The hour a session (2026-11-27) closes at, ET: 13:00 on NYSE's half days
// (July 3, the day after Thanksgiving and December 24), else 16:00
function closeHour(session: string): number {
  const [, month, day] = session.split('-').map(Number)
  const afterThanksgiving = month === 11 && day >= 23 && day <= 29 && sessionDay(session).getUTCDay() === 5
  return afterThanksgiving || (month === 7 && day === 3) || (month === 12 && day === 24) ? 13 : 16
}

/**
 * The multiple of the interval, counted from midnight UTC as IB aligns its
 * candles, at or before an instant in Unix seconds: where the candle it falls
 * in starts, but for a session's first, which starts at the 9:30 open.
 */
export function alignedStart(time: number, interval: Interval): number {
  const length = intervalSeconds(interval)
  return Math.floor(time / length) * length
}

/**
 * When the candle that starts at start ends, both in Unix seconds. IB aligns
 * candles to the clock and not to the 9:30 open (spec 11, ticket 05): a
 * session's first 1h one is 9:30 to 10:00, and none goes past the close. A
 * daily one lasts its session's 6.5 hours.
 */
export function candleEnd(start: number, interval: Interval): number {
  const length = intervalSeconds(interval)
  if (interval === '1d') return start + length
  const end = alignedStart(start, interval) + length
  // Those of up to an hour end on the close by themselves
  if (length <= 3600) return end
  // No clock change between a candle's start and the close
  const day = new Date(start * 1000)
  const close = start - secondsSinceMidnightET(day) + closeHour(dateET(day)) * 3600
  return start < close ? Math.min(end, close) : end
}

/**
 * Seconds until the candle in progress, by its start in Unix seconds, ends: 0
 * from the very second it does (the next one hasn't come yet).
 */
export function secondsLeftInCandle(start: number, interval: Interval, now: Date): number {
  return Math.max(0, candleEnd(start, interval) - Math.floor(now.getTime() / 1000))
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

/** Minutes since midnight in ET (09:35 is 575), for a time in Unix seconds */
export function minuteET(unixSeconds: number): number {
  const parts = Object.fromEntries(
    hoursMinutes.formatToParts(unixSeconds * 1000).map((part) => [part.type, part.value]),
  )
  return Number(parts.hour) * 60 + Number(parts.minute)
}

/** 10:42:17, in ET, for a time in Unix seconds */
export function clockET(unixSeconds: number): string {
  return clock.format(unixSeconds * 1000)
}

/** Oct 22, in ET, for a time in Unix seconds */
export function dayET(unixSeconds: number): string {
  return dayMonth.format(unixSeconds * 1000)
}

/** Oct 24, 15:55, in ET: when the candle at a time in Unix seconds ends */
export function candlesEndET(lastCandle: number, interval: Interval): string {
  const end = candleEnd(lastCandle, interval)
  return `${dayET(end)}, ${timeET(end)}`
}

/** Oct 24, 15:44:12, in ET, for an ISO-8601 time */
export function dayTimeET(iso: string): string {
  return dayTime.format(Date.parse(iso))
}

// Sessions are dates (2026-10-23), worked on at noon UTC so no time zone moves their day
function sessionDay(session: string): Date {
  return new Date(`${session}T12:00:00Z`)
}

function sessionOf(day: Date): string {
  return day.toISOString().slice(0, 10)
}

/** Whether a date (2026-10-24) is a Saturday or Sunday, with no session */
export function isWeekend(session: string): boolean {
  const weekday = sessionDay(session).getUTCDay()
  return weekday === 0 || weekday === 6
}

/** The date step days after a session's, weekends skipped: the next session's, or with -1 the one before */
export function stepSession(session: string, step: 1 | -1): string {
  const day = sessionDay(session)
  do day.setUTCDate(day.getUTCDate() + step)
  while (isWeekend(sessionOf(day)))
  return sessionOf(day)
}

/** The weekday on or before a date: a weekend's Friday */
export function weekdayOnOrBefore(session: string): string {
  return isWeekend(session) ? stepSession(session, -1) : session
}

/**
 * The latest session to have opened at now, as a guess while the backend
 * hasn't said (it knows holidays): today's from 9:30 ET on a weekday, else
 * the last weekday's.
 */
export function guessLatestSession(now: Date): string {
  const today = dateET(now)
  return !isWeekend(today) && secondsSinceMidnightET(now) >= 9.5 * 3600
    ? today
    : stepSession(today, -1)
}

const sessionLabel = new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC',
  weekday: 'short',
  day: 'numeric',
  month: 'short',
})

/** Fri, Oct 23 */
export function sessionLabelOf(session: string): string {
  return sessionLabel.format(sessionDay(session))
}

const monthLabel = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' })

/** October 2026, for a month's first session date or any date in it */
export function monthLabelOf(session: string): string {
  return monthLabel.format(sessionDay(session))
}
