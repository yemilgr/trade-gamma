import { describe, expect, test } from 'vitest'
import {
  INTERVAL_GROUPS,
  INTERVALS,
  intervalName,
  intervalSeconds,
  parseInterval,
} from './interval.ts'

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

describe('parseInterval', () => {
  test.each([
    ['5', '5m'],
    ['5m', '5m'],
    ['5M', '5m'],
    ['05', '5m'],
    ['1h', '1h'],
    ['1H', '1h'],
    ['h', '1h'],
    ['m', '1m'],
    ['60', '1h'],
    ['120', '2h'],
    ['240', '4h'],
    ['60m', '1h'],
    [' 1 h ', '1h'],
    ['1 0', '10m'],
  ])('%j is %s', (text, interval) => {
    expect(parseInterval(text)).toBe(interval)
  })

  test.each(['90', '7', '45', '0', '00', '0h', '8h', '2x', 'x', '1.5', '-5', 'hm', '1hm', '1d'])(
    '%j is unavailable',
    (text) => {
      expect(parseInterval(text)).toBe('unavailable')
    },
  )

  test('nothing typed is nothing', () => {
    expect(parseInterval('')).toBeNull()
    expect(parseInterval('   ')).toBeNull()
  })
})

describe('intervalName', () => {
  test.each([
    ['1m', '1 minuto'],
    ['10m', '10 minutos'],
    ['1h', '1 hora'],
    ['2h', '2 horas'],
  ] as const)('%s is "%s"', (interval, name) => {
    expect(intervalName(interval)).toBe(name)
  })
})
