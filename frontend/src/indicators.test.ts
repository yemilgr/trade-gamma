import { describe, expect, test } from 'vitest'
import { indicatorNotices, indicatorSummary, sma, vwap, withLiveCandle } from './indicators.ts'
import type { Candle } from './types.ts'

// 2026-10-22 and 2026-10-23, 9:30 ET (13:30 UTC)
const THU_OPEN = Date.UTC(2026, 9, 22, 13, 30) / 1000
const FRI_OPEN = Date.UTC(2026, 9, 23, 13, 30) / 1000

// 5m candles from a session's open with these closes, a 1 point range around each
function candlesAt(open: number, closes: number[]): Candle[] {
  return closes.map((close, index) => ({
    time: open + index * 300,
    open: close,
    high: close + 1,
    low: close - 1,
    close,
    volume: 1000,
  }))
}

describe('the moving average of N candles', () => {
  test('is the mean close of each candle and the N−1 before it', () => {
    const candles = candlesAt(THU_OPEN, [10, 11, 12, 16, 8])
    expect(sma(candles, 3)).toEqual([
      [
        { time: THU_OPEN + 600, value: 11 },
        { time: THU_OPEN + 900, value: 13 },
        { time: THU_OPEN + 1200, value: 12 },
      ],
    ])
  })

  test('has no point before the N-th candle', () => {
    const [segment] = sma(candlesAt(THU_OPEN, [10, 11, 12, 16]), 3)
    expect(segment[0].time).toBe(THU_OPEN + 600)
  })

  test('has no stretch with fewer than N candles', () => {
    expect(sma(candlesAt(THU_OPEN, [10, 11]), 3)).toEqual([])
    expect(sma([], 3)).toEqual([])
  })

  test('takes the candles of the session before, in one stretch', () => {
    const candles = [...candlesAt(THU_OPEN, [10, 20]), ...candlesAt(FRI_OPEN, [30, 40])]
    expect(sma(candles, 3)).toEqual([
      [
        { time: FRI_OPEN, value: 20 },
        { time: FRI_OPEN + 300, value: 30 },
      ],
    ])
  })
})

// A 5m candle at a time with its high, low, close and volume
function bar(time: number, high: number, low: number, close: number, volume: number | null): Candle {
  return { time, open: close, high, low, close, volume }
}

describe("the session's VWAP", () => {
  test('weighs each candle by its typical price, (high + low + close) / 3', () => {
    // Typical prices 10, 20, 13
    const candles = [
      bar(THU_OPEN, 12, 8, 10, 100),
      bar(THU_OPEN + 300, 24, 15, 21, 300),
      bar(THU_OPEN + 600, 15, 11, 13, 600),
    ]
    expect(vwap(candles)).toEqual([
      [
        { time: THU_OPEN, value: 10 },
        { time: THU_OPEN + 300, value: 17.5 },
        { time: THU_OPEN + 600, value: 14.8 },
      ],
    ])
  })

  test("starts again at each session's first candle, a stretch for each", () => {
    const candles = [
      bar(THU_OPEN, 12, 8, 10, 100),
      bar(THU_OPEN + 300, 24, 15, 21, 300),
      bar(FRI_OPEN, 33, 27, 30, 500),
      bar(FRI_OPEN + 300, 42, 39, 39, 500),
    ]
    expect(vwap(candles)).toEqual([
      [
        { time: THU_OPEN, value: 10 },
        { time: THU_OPEN + 300, value: 17.5 },
      ],
      [
        { time: FRI_OPEN, value: 30 },
        { time: FRI_OPEN + 300, value: 35 },
      ],
    ])
  })

  test('a candle with no volume adds nothing, and has no point before the first with one', () => {
    const candles = [
      bar(THU_OPEN, 54, 48, 51, null),
      bar(THU_OPEN + 300, 12, 8, 10, 100),
      bar(THU_OPEN + 600, 63, 57, 60, null),
      bar(THU_OPEN + 900, 24, 15, 21, 300),
    ]
    expect(vwap(candles)).toEqual([
      [
        { time: THU_OPEN + 300, value: 10 },
        { time: THU_OPEN + 600, value: 10 },
        { time: THU_OPEN + 900, value: 17.5 },
      ],
    ])
  })

  test('a session with no volume has no stretch', () => {
    const candles = [
      bar(THU_OPEN, 12, 8, 10, null),
      bar(THU_OPEN + 300, 24, 15, 21, null),
      bar(FRI_OPEN, 33, 27, 30, 500),
    ]
    expect(vwap(candles)).toEqual([[{ time: FRI_OPEN, value: 30 }]])
  })

  test("candles with no volume at all, as an index's, have none", () => {
    expect(vwap([bar(THU_OPEN, 12, 8, 10, null), bar(FRI_OPEN, 33, 27, 30, null)])).toEqual([])
  })
})

describe('the live candle', () => {
  const candles = candlesAt(THU_OPEN, [10, 11, 12])

  test('in progress, it moves the last point', () => {
    const live = { ...candles[2], close: 15 }
    expect(sma(withLiveCandle(candles, live), 3)[0].at(-1)).toEqual({ time: THU_OPEN + 600, value: 12 })
  })

  test("in progress, it moves the VWAP's last point", () => {
    const session = [bar(THU_OPEN, 12, 8, 10, 100), bar(THU_OPEN + 300, 24, 15, 21, 100)]
    // Typical price 20 with 300 shares now, not 100
    const live = bar(THU_OPEN + 300, 24, 15, 21, 300)
    expect(vwap(withLiveCandle(session, live))[0].at(-1)).toEqual({ time: THU_OPEN + 300, value: 17.5 })
  })

  test('a new one adds a point', () => {
    const [next] = candlesAt(THU_OPEN + 900, [16])
    expect(sma(withLiveCandle(candles, next), 3)[0].at(-1)).toEqual({ time: THU_OPEN + 900, value: 13 })
  })

  test('one older than the last changes nothing', () => {
    const old = { ...candles[1], close: 50 }
    expect(withLiveCandle(candles, old)).toEqual(candles)
  })
})

describe('what each indicator says in the dropdown', () => {
  const closes = (count: number) => Array.from({ length: count }, (_, index) => 100 + index)

  test('a moving average with fewer candles than its N: too few at the interval', () => {
    const few = { text: 'pocas velas a 1h', disables: false }
    expect(indicatorNotices(candlesAt(THU_OPEN, closes(30)), '1h')).toEqual({
      vwap: null,
      sma20: null,
      sma50: few,
      sma200: few,
    })
  })

  test("the VWAP with candles of no volume, as an index's: none, and its switch disabled", () => {
    const candles = candlesAt(THU_OPEN, closes(30)).map((candle) => ({ ...candle, volume: null }))
    expect(indicatorNotices(candles, '1h').vwap).toEqual({ text: 'sin volumen', disables: true })
  })

  test('nothing with no candles, while a ticker loads', () => {
    expect(indicatorNotices([], '1h')).toEqual({ vwap: null, sma20: null, sma50: null, sma200: null })
  })
})

describe("the dropdown's summary", () => {
  const none = { vwap: null, sma20: null, sma50: null, sma200: null }

  test('the titles of those on, in order', () => {
    expect(indicatorSummary({ vwap: true, sma20: true, sma50: false, sma200: true }, none)).toBe(
      'VWAP · 20 · 200',
    )
  })

  test('none on', () => {
    expect(indicatorSummary({ vwap: false, sma20: false, sma50: false, sma200: false }, none)).toBe(
      'ninguno',
    )
  })

  test('not one that draws nothing: the VWAP with no volume, a moving average with too few candles', () => {
    const notices = {
      ...none,
      vwap: { text: 'sin volumen', disables: true },
      sma200: { text: 'pocas velas a 1h', disables: false },
    }
    expect(indicatorSummary({ vwap: true, sma20: true, sma50: false, sma200: true }, notices)).toBe('20')
  })
})
