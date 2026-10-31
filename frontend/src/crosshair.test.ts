import { describe, expect, test } from 'vitest'
import { candleAt } from './crosshair.ts'

// Three 5m candles from 9:30 ET on Oct 30 2026, in Unix seconds
const NINE_THIRTY = 1793367000
const FIVE = 300
const times = [NINE_THIRTY, NINE_THIRTY + FIVE, NINE_THIRTY + 2 * FIVE]

describe('candleAt', () => {
  test('is the candle of the interval the instant falls in', () => {
    // 9:37:30, under a 1m chart's cursor: the 5m candle of 9:35
    expect(candleAt(NINE_THIRTY + 450, times, FIVE)).toBe(NINE_THIRTY + FIVE)
    // The start of a candle is its own
    expect(candleAt(NINE_THIRTY + 2 * FIVE, times, FIVE)).toBe(NINE_THIRTY + 2 * FIVE)
  })

  test('is none before the first candle', () => {
    expect(candleAt(NINE_THIRTY - 1, times, FIVE)).toBeNull()
  })

  test('is the last candle until it ends, then none: a past session has no candle of today', () => {
    expect(candleAt(NINE_THIRTY + 3 * FIVE - 1, times, FIVE)).toBe(NINE_THIRTY + 2 * FIVE)
    expect(candleAt(NINE_THIRTY + 3 * FIVE, times, FIVE)).toBeNull()
    expect(candleAt(NINE_THIRTY + 86400, times, FIVE)).toBeNull()
  })

  test('is none in a gap between candles, a session close or a candle missing', () => {
    const gapped = [NINE_THIRTY, NINE_THIRTY + 3 * FIVE]

    expect(candleAt(NINE_THIRTY + FIVE + 10, gapped, FIVE)).toBeNull()
  })

  test('is none with no candles', () => {
    expect(candleAt(NINE_THIRTY, [], FIVE)).toBeNull()
  })
})
