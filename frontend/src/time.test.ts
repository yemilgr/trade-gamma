import { describe, expect, test } from 'vitest'
import { intervalSeconds, type Interval } from './interval.ts'
import {
  candleEnd,
  candleSession,
  futureSessionAt,
  candlesEndET,
  isDaily,
  lastSessionLength,
  minuteET,
  minutesSeconds,
  opensSession,
  secondsLeftInCandle,
  sessionStarts,
  timeET,
} from './time.ts'

// Unix seconds of an ISO-8601 time
function at(iso: string): number {
  return Date.parse(iso) / 1000
}

describe('candleSession', () => {
  test('is the session a candle carries: 20:00 ET on Monday of Tuesday\'s Globex session', () => {
    expect(candleSession({ time: at('2026-10-20T00:00:00Z'), session: '2026-10-20' })).toBe('2026-10-20')
  })

  test("is the date in ET of a candle's start when it carries none, as a stock's", () => {
    expect(candleSession({ time: at('2026-10-20T00:00:00Z') })).toBe('2026-10-19')
    expect(candleSession({ time: at('2026-10-22T13:30:00Z') })).toBe('2026-10-22')
  })
})

describe('the sessions of candles that carry one', () => {
  // Monday 19:50 ET, of Monday's Globex session; Monday 20:00 and Tuesday 00:05 ET, of Tuesday's
  const candles = [
    { time: at('2026-10-19T23:50:00Z'), session: '2026-10-19' },
    { time: at('2026-10-20T00:00:00Z'), session: '2026-10-20' },
    { time: at('2026-10-20T04:05:00Z'), session: '2026-10-20' },
  ]

  test('start where the session carried changes, not at midnight ET', () => {
    expect(sessionStarts(candles)).toEqual([1])
  })

  test('count the last session from its 20:00 ET start', () => {
    expect(lastSessionLength(candles)).toBe(2)
  })

  test('open with the candle whose carried session is another, not with the date', () => {
    expect(opensSession(candles[0], candles[1])).toBe(true)
    expect(opensSession(candles[1], candles[2])).toBe(false)
  })
})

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

describe('candleEnd', () => {
  // The hours each candle of a day starts at, and the last one's end, in ET
  const chain = (day: string, offset: string, interval: Interval, hours: string[]) => {
    const times = hours.map((hour) => at(`${day}T${hour}:00${offset}`))
    for (const [index, start] of times.slice(0, -1).entries()) {
      expect([interval, hours[index], timeET(candleEnd(start, interval))]).toEqual([interval, hours[index], hours[index + 1]])
    }
  }

  test("is where IB starts the next candle, or the close, in winter", () => {
    const winter = (interval: Interval, hours: string[]) => chain('2026-11-25', '-05:00', interval, hours)
    winter('20m', ['09:30', '09:40', '10:00'])
    winter('1h', ['09:30', '10:00', '11:00'])
    winter('1h', ['15:00', '16:00'])
    winter('2h', ['09:30', '11:00', '13:00', '15:00', '16:00'])
    winter('3h', ['09:30', '10:00', '13:00', '16:00'])
    winter('4h', ['09:30', '11:00', '15:00', '16:00'])
  })

  test('and in summer, an hour of UTC apart', () => {
    const summer = (interval: Interval, hours: string[]) => chain('2026-07-15', '-04:00', interval, hours)
    summer('20m', ['09:30', '09:40', '10:00'])
    summer('1h', ['09:30', '10:00', '11:00'])
    summer('2h', ['09:30', '10:00', '12:00', '14:00', '16:00'])
    summer('3h', ['09:30', '11:00', '14:00', '16:00'])
    summer('4h', ['09:30', '12:00', '16:00'])
  })

  test('is 13:00 at most on a half day', () => {
    chain('2026-11-27', '-05:00', '2h', ['09:30', '11:00', '13:00'])
    chain('2026-11-27', '-05:00', '3h', ['09:30', '10:00', '13:00'])
    chain('2026-11-27', '-05:00', '4h', ['09:30', '11:00', '13:00'])
    chain('2026-12-24', '-05:00', '4h', ['11:00', '13:00'])
    chain('2025-07-03', '-04:00', '4h', ['12:00', '13:00'])
    // Other Fridays of November are whole
    chain('2026-11-20', '-05:00', '4h', ['11:00', '15:00'])
  })

  test('is a whole interval on for those that divide the open, and the session for a day', () => {
    const start = at('2026-11-25T09:30:00-05:00')
    for (const interval of ['1m', '2m', '3m', '5m', '10m', '15m', '30m', '1d'] as const) {
      expect(candleEnd(start, interval)).toBe(start + intervalSeconds(interval))
    }
  })
})

describe('secondsLeftInCandle', () => {
  test('counts down to the end of the candle in progress', () => {
    // The 5-minute candle of 10:05 ET on the 28th, at 10:07:48 ET
    const start = at('2026-10-28T14:05:00Z')
    expect(secondsLeftInCandle(start, '5m', new Date('2026-10-28T14:07:48Z'))).toBe(132)
  })

  test("goes by when the session's first candle ends, not by its interval", () => {
    // Candles of 9:30 ET, at 9:35 ET
    const start = at('2026-10-28T13:30:00Z')
    const now = new Date('2026-10-28T13:35:00Z')
    expect(secondsLeftInCandle(start, '20m', now)).toBe(5 * 60)
    expect(secondsLeftInCandle(start, '1h', now)).toBe(25 * 60)
  })

  test('ends at 16:00 ET, the close, if the candle would go past it', () => {
    // The 4-hour candle of 15:00 ET, at 15:50 ET
    const start = at('2026-11-25T20:00:00Z')
    expect(secondsLeftInCandle(start, '4h', new Date('2026-11-25T20:50:00Z'))).toBe(10 * 60)
  })

  test('is 0 once the candle has ended and the next one has not come', () => {
    // The 5-minute candle of 10:05 ET, at 10:10:03 ET
    const start = at('2026-10-28T14:05:00Z')
    const left = secondsLeftInCandle(start, '5m', new Date('2026-10-28T14:10:03Z'))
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

describe('futureSessionAt', () => {
  const of = (iso: string) => futureSessionAt(Date.parse(iso))

  test("is the day a session ends: Monday's 20:00 ET is Tuesday's", () => {
    expect(of('2026-12-14T20:00:00-05:00')).toBe('2026-12-15')
    expect(of('2026-12-14T17:59:00-05:00')).toBe('2026-12-14')
    expect(of('2026-12-14T18:00:00-05:00')).toBe('2026-12-15')
  })

  test("goes on past midnight: Tuesday's 00:10 ET is still Tuesday's", () => {
    expect(of('2026-12-15T00:10:00-05:00')).toBe('2026-12-15')
  })

  test("Sunday's evening opens Monday's, and Friday's after 18:00 is Monday's too", () => {
    expect(of('2026-12-13T18:00:00-05:00')).toBe('2026-12-14')
    expect(of('2026-12-11T18:30:00-05:00')).toBe('2026-12-14')
    expect(of('2026-12-12T12:00:00-05:00')).toBe('2026-12-14')
  })
})
