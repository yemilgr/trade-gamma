import { describe, expect, test } from 'vitest'
import { INTERVAL_GROUPS, INTERVALS, intervalSeconds } from './interval.ts'

describe('the intervals', () => {
  test("are IB's bar sizes of minutes and hours but 8 hours, shortest first", () => {
    expect(INTERVALS).toEqual([
      '1m',
      '2m',
      '3m',
      '5m',
      '10m',
      '15m',
      '20m',
      '30m',
      '1h',
      '2h',
      '3h',
      '4h',
    ])
  })

  test.each([
    ['1m', 60],
    ['2m', 120],
    ['3m', 180],
    ['5m', 300],
    ['10m', 600],
    ['15m', 900],
    ['20m', 1200],
    ['30m', 1800],
    ['1h', 3600],
    ['2h', 7200],
    ['3h', 10800],
    ['4h', 14400],
  ] as const)('a %s candle lasts %i seconds', (interval, seconds) => {
    expect(intervalSeconds(interval)).toBe(seconds)
  })

  test('the dropdown groups them in minutes and hours', () => {
    expect(INTERVAL_GROUPS).toEqual([
      { label: 'minutos', intervals: ['1m', '2m', '3m', '5m', '10m', '15m', '20m', '30m'] },
      { label: 'horas', intervals: ['1h', '2h', '3h', '4h'] },
    ])
  })
})
