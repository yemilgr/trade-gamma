// The candles' intervals: IB's bar sizes of minutes and hours but 8 hours,
// longer than a session, and a day (a session's regular hours, 6.5 h). What the API and /ws take (docs/SPEC.md §7.7)

const SECONDS = {
  '1m': 60,
  '2m': 120,
  '3m': 180,
  '5m': 300,
  '10m': 600,
  '15m': 900,
  '20m': 1200,
  '30m': 1800,
  '1h': 3600,
  '2h': 7200,
  '3h': 10800,
  '4h': 14400,
  '1d': 23400,
} as const

export type Interval = keyof typeof SECONDS

/** Every interval, shortest first */
export const INTERVALS = Object.keys(SECONDS) as Interval[]

/** The top bar's dropdown's groups of intervals, in order: minutes, then hours */
export const INTERVAL_GROUPS: { label: string; intervals: Interval[] }[] = [
  { label: 'minutes', intervals: INTERVALS.filter((interval) => interval.endsWith('m')) },
  { label: 'hours', intervals: INTERVALS.filter((interval) => interval.endsWith('h')) },
  { label: 'days', intervals: INTERVALS.filter((interval) => interval.endsWith('d')) },
]

/** A candle's length in seconds */
export function intervalSeconds(interval: Interval): number {
  return SECONDS[interval]
}

/** As the interval dialog says it understood it: "1 minute", "2 hours" */
export function intervalName(interval: Interval): string {
  const count = parseInt(interval, 10)
  const unit = interval.endsWith('d') ? 'day' : interval.endsWith('h') ? 'hour' : 'minute'
  return `${count} ${unit}${count === 1 ? '' : 's'}`
}

/** What the interval dialog understands of what's typed */
export type ParsedInterval =
  | { type: 'interval'; interval: Interval }
  // Typed, but no interval
  | { type: 'unavailable' }
  // Nothing typed
  | { type: 'empty' }

/**
 * The interval typed, as the interval dialog reads it: a number alone is
 * minutes, m or h marks minutes or hours (either case, spaces ignored), a
 * unit alone is 1 of it; minutes that are an interval's hours are those
 * hours (60 is 1h). Nothing typed is empty; anything else, unavailable.
 */
export function parseInterval(text: string): ParsedInterval {
  const typed = text.replace(/\s+/g, '').toLowerCase()
  if (!typed) return { type: 'empty' }
  const match = /^(\d*)([mhd]?)$/.exec(typed)
  if (!match) return { type: 'unavailable' }
  const [, digits, unit] = match
  // A unit alone is 1 of it; leading zeros don't count
  const count = digits ? Number(digits) : 1
  if (unit === 'd') {
    // Only a day (a session's candle is not a whole number of days)
    return count === 1 ? { type: 'interval', interval: '1d' } : { type: 'unavailable' }
  }
  const seconds = count * (unit === 'h' ? 3600 : 60)
  const interval = INTERVALS.find((candidate) => candidate !== '1d' && SECONDS[candidate] === seconds)
  return interval ? { type: 'interval', interval } : { type: 'unavailable' }
}

// Where this browser keeps the interval last chosen
const KEY = 'trade-gamma.interval'

/**
 * The interval this browser kept: 5m if it keeps nothing (a private window)
 * or what it kept isn't an interval.
 */
export function loadInterval(): Interval {
  try {
    const kept = localStorage.getItem(KEY)
    if (INTERVALS.includes(kept as Interval)) return kept as Interval
  } catch {
    // Unreadable: start at 5m
  }
  return '5m'
}

/** Keeps the interval in this browser, if it lets it be kept. */
export function saveInterval(interval: Interval) {
  try {
    localStorage.setItem(KEY, interval)
  } catch {
    // Not kept: the next page load starts at 5m
  }
}
