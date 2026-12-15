import { describe, expect, it } from 'vitest'
import { followSpot } from './liveCandle.ts'

const candle = { time: 1000, open: 10, high: 12, low: 9, close: 11, volume: 5 }

describe('followSpot', () => {
  it('moves the close of the candle in progress', () => {
    expect(followSpot(candle, 11.5, 1100, 1300)).toEqual({ ...candle, close: 11.5 })
  })
  it('stretches the high and the low', () => {
    expect(followSpot(candle, 13, 1100, 1300)?.high).toBe(13)
    expect(followSpot(candle, 8, 1100, 1300)?.low).toBe(8)
  })
  it('leaves a candle that is over, or not started, as it is', () => {
    expect(followSpot(candle, 11.5, 1300, 1300)).toBeNull()
    expect(followSpot(candle, 11.5, 999, 1300)).toBeNull()
  })
  it('changes nothing for the same price or no candle', () => {
    expect(followSpot(candle, 11, 1100, 1300)).toBeNull()
    expect(followSpot(undefined, 11, 1100, 1300)).toBeNull()
  })
})
