import { describe, expect, test } from 'vitest'
import {
  candlesEndET,
  isDaily,
  lastSessionLength,
  minuteET,
  minutesSeconds,
  opensSession,
  secondsLeftInCandle,
  sessionStarts,
} from './time.ts'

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

  test('with pre-market candles is the first of the day, 04:00 ET, one line per session', () => {
    const times = [
      at('2026-10-22T08:00:00Z'), // 04:00 ET
      at('2026-10-22T13:25:00Z'), // 09:25
      at('2026-10-22T13:30:00Z'), // 09:30, the regular open: no line
      at('2026-10-22T19:55:00Z'),
      at('2026-10-23T08:00:00Z'), // 04:00 ET on the next day
      at('2026-10-23T13:30:00Z'),
    ]
    expect(sessionStarts(times)).toEqual([4])
    expect(isDaily(times.slice(3))).toBe(false)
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
    expect(candlesEndET(at('2026-10-24T19:50:00Z'), '5m')).toBe('Oct 24, 15:55')
  })

  test('goes by the interval', () => {
    expect(candlesEndET(at('2026-10-22T13:30:00Z'), '15m')).toBe('Oct 22, 09:45')
  })
})

describe('secondsLeftInCandle', () => {
  test('counts down to the end of the candle in progress, from its start', () => {
    // The 5-minute candle of 10:05 ET on the 28th, at 10:07:48 ET
    const start = at('2026-10-28T14:05:00Z')
    expect(secondsLeftInCandle(start, 300, new Date('2026-10-28T14:07:48Z'))).toBe(132)
  })

  test('goes by the candle, not by multiples of the interval since midnight', () => {
    // Candles of 9:30 ET, at 9:45 ET: midnight's multiples would end them at 9:40 and 10:00
    const start = at('2026-10-28T13:30:00Z')
    const now = new Date('2026-10-28T13:45:00Z')
    expect(secondsLeftInCandle(start, 1200, now)).toBe(5 * 60)
    expect(secondsLeftInCandle(start, 3600, now)).toBe(45 * 60)
  })

  test('ends at 16:00 ET, the close, if the candle would go past it', () => {
    // The 1-hour candle of 15:30 ET, at 15:50 ET
    const start = at('2026-10-28T19:30:00Z')
    expect(secondsLeftInCandle(start, 3600, new Date('2026-10-28T19:50:00Z'))).toBe(10 * 60)
  })

  test('is 0 once the candle has ended and the next one has not come', () => {
    // The 5-minute candle of 10:05 ET, at 10:10:03 ET
    const start = at('2026-10-28T14:05:00Z')
    const left = secondsLeftInCandle(start, 300, new Date('2026-10-28T14:10:03Z'))
    expect(minutesSeconds(left)).toBe('00:00')
  })
})

describe('minuteET', () => {
  test('is the minutes since midnight in ET, in summer and winter time', () => {
    expect(minuteET(at('2026-10-22T13:30:00Z'))).toBe(9 * 60 + 30)
    expect(minuteET(at('2026-11-02T14:30:00Z'))).toBe(9 * 60 + 30)
  })
})

describe('isDaily', () => {
  const day = 24 * 3600
  test('candles a day or more apart', () => {
    expect(isDaily([0, day, 2 * day])).toBe(true)
    expect(isDaily([0, 3 * day])).toBe(true)
  })
  test('intraday ones, overnight gap included', () => {
    expect(isDaily([0, 300])).toBe(false)
    expect(isDaily([0, 4 * 3600, 24 * 3600])).toBe(false)
    expect(isDaily([0])).toBe(false)
  })
})
