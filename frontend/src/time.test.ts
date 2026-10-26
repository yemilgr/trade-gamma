import { describe, expect, test } from 'vitest'
import { candlesEndET, lastSessionLength, opensSession, sessionStarts } from './time.ts'

// Unix seconds of an ISO-8601 time
function at(iso: string): number {
  return Date.parse(iso) / 1000
}

describe('lastSessionLength', () => {
  test('counts the candles of the last one of several sessions', () => {
    const times = [
      at('2026-10-21T13:30:00Z'),
      at('2026-10-21T19:55:00Z'),
      at('2026-10-22T13:30:00Z'),
      at('2026-10-22T13:35:00Z'),
      at('2026-10-22T13:40:00Z'),
    ]
    expect(lastSessionLength(times)).toBe(3)
  })

  test('counts them all when there is one session', () => {
    expect(lastSessionLength([at('2026-10-22T13:30:00Z'), at('2026-10-22T13:35:00Z')])).toBe(2)
  })

  test('is none without candles', () => {
    expect(lastSessionLength([])).toBe(0)
  })

  test('is the new candle alone once it opens a session', () => {
    // 09:30 ET on the 23rd, after the 22nd's close
    const times = [at('2026-10-22T19:50:00Z'), at('2026-10-22T19:55:00Z'), at('2026-10-23T13:30:00Z')]
    expect(lastSessionLength(times)).toBe(1)
  })

  test('goes by the date in New York, not in UTC', () => {
    // 19:55 and 20:05 ET on the 22nd: the second is the 23rd in UTC
    const times = [at('2026-10-21T19:55:00Z'), at('2026-10-22T23:55:00Z'), at('2026-10-23T00:05:00Z')]
    expect(lastSessionLength(times)).toBe(2)
  })
})

describe('sessionStarts', () => {
  test('is the first candle of each session after the first', () => {
    const times = [
      at('2026-10-21T13:30:00Z'),
      at('2026-10-21T19:55:00Z'),
      at('2026-10-22T13:30:00Z'),
      at('2026-10-22T13:35:00Z'),
      at('2026-10-23T19:55:00Z'),
      // 09:30 ET on Monday, after Friday's close
      at('2026-10-26T13:30:00Z'),
    ]
    expect(sessionStarts(times)).toEqual([2, 4, 5])
  })

  test('is none with one session', () => {
    expect(sessionStarts([at('2026-10-22T13:30:00Z'), at('2026-10-22T19:55:00Z')])).toEqual([])
  })

  test('is none without candles', () => {
    expect(sessionStarts([])).toEqual([])
  })

  test('goes by the date in New York, not in UTC', () => {
    // 19:55 and 20:05 ET on the 22nd: the second is the 23rd in UTC
    const times = [at('2026-10-22T23:55:00Z'), at('2026-10-23T00:05:00Z')]
    expect(sessionStarts(times)).toEqual([])
  })
})

describe('opensSession', () => {
  test('is a candle the day after the last one, in 1m at the open', () => {
    expect(opensSession(at('2026-10-22T19:59:00Z'), at('2026-10-23T13:30:00Z'))).toBe(true)
  })

  test('is not a candle of the same session', () => {
    expect(opensSession(at('2026-10-22T13:30:00Z'), at('2026-10-22T13:31:00Z'))).toBe(false)
  })

  test('is the first candle on the chart', () => {
    expect(opensSession(undefined, at('2026-10-22T13:30:00Z'))).toBe(true)
  })

  test('goes by the date in New York, not in UTC', () => {
    // 19:55 and 20:05 ET on the 22nd: the second is the 23rd in UTC
    expect(opensSession(at('2026-10-22T23:55:00Z'), at('2026-10-23T00:05:00Z'))).toBe(false)
  })
})

describe('candlesEndET', () => {
  test('is when the last candle ends, in New York', () => {
    // The 5-minute candle of 15:50 ET on the 24th
    expect(candlesEndET(at('2026-10-24T19:50:00Z'), '5m')).toBe('24 oct, 15:55')
  })

  test('goes by the interval', () => {
    expect(candlesEndET(at('2026-10-22T13:30:00Z'), '15m')).toBe('22 oct, 09:45')
  })
})
