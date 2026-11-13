import { describe, expect, it } from 'vitest'
import { edgeRequest, needsEarlier, prepend, prependedCount, sameView, shiftRange, viewOf } from './earlier.ts'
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
    expect(prependedCount([candle(30), candle(40)], [candle(10), candle(30), candle(50)])).toBe(0)
    expect(prependedCount([candle(30)], [])).toBe(0)
  })
})

describe('prependedCount with the tail changed', () => {
  it('still finds the candles put before', () => {
    expect(
      prependedCount([candle(30), candle(40)], [candle(10), candle(20), candle(30), candle(40), candle(50)]),
    ).toBe(2)
  })
})

describe('edgeRequest', () => {
  it('asks nothing for the first range heard (the initial fit or a prepend)', () => {
    expect(edgeRequest({ from: 0, to: 40 }, null, 0)).toEqual({ ask: false, entering: false })
  })
  it('asks when the view enters the edge', () => {
    expect(edgeRequest({ from: 40, to: 90 }, 80, 0)).toEqual({ ask: true, entering: true })
  })
  it('asks when the view keeps moving left at the edge, not when it stays or moves away', () => {
    expect(edgeRequest({ from: 10, to: 60 }, 20, 0)).toEqual({ ask: true, entering: false })
    expect(edgeRequest({ from: 10, to: 60 }, 10, 0).ask).toBe(false)
    expect(edgeRequest({ from: 30, to: 80 }, 10, 0).ask).toBe(false)
  })
  it('asks nothing away from the edge', () => {
    expect(edgeRequest({ from: 90, to: 140 }, 100, 0).ask).toBe(false)
    expect(edgeRequest(null, 100, 0).ask).toBe(false)
  })
})

describe('viewOf and sameView', () => {
  const loaded = { symbol: 'SPY', interval: '5m', session: null }
  const regular = { time: 1, open: 1, high: 1, low: 1, close: 1, volume: 1 }
  const premarket = { ...regular, time: 0, premarket: true }

  it('marks the pre-market on when a loaded candle is of it', () => {
    expect(viewOf(loaded, [regular]).premarket).toBe(false)
    expect(viewOf(loaded, [premarket, regular]).premarket).toBe(true)
  })

  it('does not keep earlier candles loaded with the pre-market once it is off, nor the reverse', () => {
    const on = viewOf(loaded, [premarket, regular])
    const off = viewOf(loaded, [regular])
    expect(sameView(on, off)).toBe(false)
    expect(sameView(off, on)).toBe(false)
    expect(sameView(on, viewOf(loaded, [premarket, regular]))).toBe(true)
  })

  it('still tells a ticker, interval or session apart', () => {
    const base = viewOf(loaded, [regular])
    expect(sameView(base, viewOf({ ...loaded, symbol: 'QQQ' }, [regular]))).toBe(false)
    expect(sameView(base, viewOf({ ...loaded, interval: '1m' }, [regular]))).toBe(false)
    expect(sameView(base, viewOf({ ...loaded, session: '2026-11-12' }, [regular]))).toBe(false)
  })
})
