// The candles' intervals: IB's bar sizes of minutes and hours but 8 hours,
// longer than a session. What the API and /ws take (docs/SPEC.md §7.7)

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
} as const

export type Interval = keyof typeof SECONDS

/** Every interval, shortest first */
export const INTERVALS = Object.keys(SECONDS) as Interval[]

/** The top bar's dropdown's groups of intervals, in order: minutes, then hours */
export const INTERVAL_GROUPS: { label: string; intervals: Interval[] }[] = [
  { label: 'minutos', intervals: INTERVALS.filter((interval) => interval.endsWith('m')) },
  { label: 'horas', intervals: INTERVALS.filter((interval) => interval.endsWith('h')) },
]

/** A candle's length in seconds */
export function intervalSeconds(interval: Interval): number {
  return SECONDS[interval]
}
