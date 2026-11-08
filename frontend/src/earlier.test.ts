import { describe, expect, it } from 'vitest'
import { needsEarlier, prepend, prependedCount, shiftRange } from './earlier.ts'
import type { Candle } from './types.ts'

const candle = (time: number): Candle => ({ time, open: 1, high: 2, low: 0, close: 1, volume: 1 })
const times = (candles: Candle[]) => candles.map((c) => c.time)

describe('needsEarlier', () => {
  it('is true when the view reaches within the threshold of the first candle', () => {
    expect(needsEarlier({ from: 49, to: 100 }, 0)).toBe(true)
    expect(needsEarlier({ from: -10, to: 40 }, 0)).toBe(true)
  })
  it('is false at the threshold and beyond', () => {
    expect(needsEarlier({ from: 50, to: 100 }, 0)).toBe(false)
    expect(needsEarlier({ from: 300, to: 400 }, 0)).toBe(false)
  })
  it('is false with no range yet', () => {
    expect(needsEarlier(null, 0)).toBe(false)
  })
  it('measures from the first index and a custom threshold', () => {
    expect(needsEarlier({ from: 12, to: 30 }, 10, 5)).toBe(true)
    expect(needsEarlier({ from: 15, to: 30 }, 10, 5)).toBe(false)
  })
})

describe('prepend', () => {
  it('puts earlier candles before the loaded ones in time order', () => {
    expect(times(prepend([candle(30), candle(40)], [candle(10), candle(20)]))).toEqual([10, 20, 30, 40])
  })
  it('drops repeats, keeping the loaded candle', () => {
    const loaded = [{ ...candle(30), close: 9 }, candle(40)]
    const result = prepend(loaded, [candle(20), candle(30)])
    expect(times(result)).toEqual([20, 30, 40])
    expect(result[1].close).toBe(9)
  })
  it('sorts earlier candles that come out of order', () => {
    expect(times(prepend([candle(30)], [candle(20), candle(10)]))).toEqual([10, 20, 30])
  })
  it('returns the loaded array itself with nothing earlier', () => {
    const loaded = [candle(30)]
    expect(prepend(loaded, [])).toBe(loaded)
  })
})

describe('shiftRange', () => {
  it('moves both ends by the candles added', () => {
    expect(shiftRange({ from: -3.5, to: 40 }, 10)).toEqual({ from: 6.5, to: 50 })
  })
})

describe('prependedCount', () => {
  it('counts the candles added before the previous first one', () => {
    expect(prependedCount([candle(30), candle(40)], [candle(10), candle(20), candle(30), candle(40)])).toBe(2)
  })
  it('is 0 for a new series, an empty one, or candles added after', () => {
    expect(prependedCount([], [candle(10)])).toBe(0)
    expect(prependedCount([candle(30)], [candle(10), candle(20)])).toBe(0)
    expect(prependedCount([candle(30)], [candle(30), candle(40)])).toBe(0)
    expect(prependedCount([candle(30)], [])).toBe(0)
  })
})
