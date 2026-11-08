import { afterEach, describe, expect, test, vi } from 'vitest'
import {
  INTERVAL_GROUPS,
  INTERVALS,
  intervalName,
  intervalSeconds,
  loadInterval,
  parseInterval,
  saveInterval,
} from './interval.ts'

afterEach(() => vi.unstubAllGlobals())

// A localStorage that keeps what it's given, or throws as a private window's may
function stubStorage(store: Record<string, string> | 'throws') {
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => {
      if (store === 'throws') throw new Error('denied')
      return store[key] ?? null
    },
    setItem: (key: string, value: string) => {
      if (store === 'throws') throw new Error('denied')
      store[key] = value
    },
  })
}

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
      '1d',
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
    ['1d', 23400],
  ] as const)('a %s candle lasts %i seconds', (interval, seconds) => {
    expect(intervalSeconds(interval)).toBe(seconds)
  })

  test('the dropdown groups them in minutes and hours', () => {
    expect(INTERVAL_GROUPS).toEqual([
      { label: 'minutes', intervals: ['1m', '2m', '3m', '5m', '10m', '15m', '20m', '30m'] },
      { label: 'hours', intervals: ['1h', '2h', '3h', '4h'] },
      { label: 'days', intervals: ['1d'] },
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
    ['1d', '1d'],
    ['1D', '1d'],
    ['d', '1d'],
  ] as const)('%j is %s', (text, interval) => {
    expect(parseInterval(text)).toEqual({ type: 'interval', interval })
  })

  test.each(['90', '7', '45', '0', '00', '0h', '8h', '2x', 'x', '1.5', '-5', 'hm', '1hm', '2d', '1440'])(
    '%j is unavailable',
    (text) => {
      expect(parseInterval(text)).toEqual({ type: 'unavailable' })
    },
  )

  test('nothing typed is nothing', () => {
    expect(parseInterval('')).toEqual({ type: 'empty' })
    expect(parseInterval('   ')).toEqual({ type: 'empty' })
  })
})

describe('intervalName', () => {
  test.each([
    ['1m', '1 minute'],
    ['10m', '10 minutes'],
    ['1d', '1 day'],
    ['1h', '1 hour'],
    ['2h', '2 hours'],
  ] as const)('%s is "%s"', (interval, name) => {
    expect(intervalName(interval)).toBe(name)
  })
})

describe('the interval kept in the browser', () => {
  test('comes back as it was left', () => {
    stubStorage({})
    saveInterval('30m')
    expect(loadInterval()).toBe('30m')
    saveInterval('1h')
    expect(loadInterval()).toBe('1h')
  })

  test('is 5m with nothing kept', () => {
    stubStorage({})
    expect(loadInterval()).toBe('5m')
  })

  test('is 5m if what was kept is not an interval', () => {
    stubStorage({ 'trade-gamma.interval': '7m' })
    expect(loadInterval()).toBe('5m')
    stubStorage({ 'trade-gamma.interval': '{"interval":' })
    expect(loadInterval()).toBe('5m')
    stubStorage({ 'trade-gamma.interval': 'toString' })
    expect(loadInterval()).toBe('5m')
  })

  test('is 5m, and nothing fails, if the browser keeps nothing', () => {
    stubStorage('throws')
    expect(loadInterval()).toBe('5m')
    expect(() => saveInterval('30m')).not.toThrow()
  })
})
