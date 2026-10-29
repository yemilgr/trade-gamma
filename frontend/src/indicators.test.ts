import { describe, expect, test } from 'vitest'
import { indicatorNotices, indicatorSummary, sma, withLiveCandle } from './indicators.ts'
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

describe('the live candle', () => {
  const candles = candlesAt(THU_OPEN, [10, 11, 12])

  test('in progress, it moves the last point', () => {
    const live = { ...candles[2], close: 15 }
    expect(sma(withLiveCandle(candles, live), 3)[0].at(-1)).toEqual({ time: THU_OPEN + 600, value: 12 })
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
      sma20: null,
      sma50: few,
      sma200: few,
    })
  })

  test('nothing with no candles, while a ticker loads', () => {
    expect(indicatorNotices([], '1h')).toEqual({ sma20: null, sma50: null, sma200: null })
  })
})

describe("the dropdown's summary", () => {
  const none = { sma20: null, sma50: null, sma200: null }

  test('the titles of those on, in order', () => {
    expect(indicatorSummary({ sma20: true, sma50: false, sma200: true }, none)).toBe('20 · 200')
  })

  test('none on', () => {
    expect(indicatorSummary({ sma20: false, sma50: false, sma200: false }, none)).toBe('ninguno')
  })

  test('not one whose notice disables it', () => {
    const notices = { ...none, sma20: { text: 'sin velas', disables: true } }
    expect(indicatorSummary({ sma20: true, sma50: true, sma200: false }, notices)).toBe('50')
  })
})
