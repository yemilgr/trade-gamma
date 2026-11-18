import { describe, expect, it } from 'vitest'
import {
  DEFAULTS,
  contextOf,
  distanceOf,
  formatPercent,
  formatResult,
  fractionOf,
  legRange,
  legRefusal,
  legResult,
  percentOf,
  priceAt,
  priceFromPercent,
  readRemembered,
  snap,
  startPrice,
  type Context,
} from './bracket.ts'

const long: Context = { long: true, size: 10, multiplier: 1, average: 100, last: 101.5, tick: 0.01, option: false }
const short: Context = { ...long, long: false, last: 99 }
const call: Context = { long: true, size: 2, multiplier: 100, average: 3.6, last: 4, tick: 0.01, option: true }

describe('legRange', () => {
  it('puts a long stop between its reach and a tick under the market', () => {
    expect(legRange('stop', long)).toEqual({ min: 75, max: 101.49 })
  })
  it('puts a long take profit from a tick over the market to its reach', () => {
    expect(legRange('take_profit', long)).toEqual({ min: 101.51, max: 200 })
  })
  it('mirrors it for a short', () => {
    expect(legRange('stop', short)).toEqual({ min: 99.01, max: 125 })
    expect(legRange('take_profit', short)).toEqual({ min: 0.01, max: 98.99 })
  })
  it('reaches further on an option', () => {
    expect(legRange('stop', call).min).toBeCloseTo(0.18, 2)
    expect(legRange('take_profit', call).max).toBeCloseTo(14.4, 2)
  })
  it('never inverts when the market is past the reach', () => {
    const far = { ...long, last: 300 }
    const range = legRange('take_profit', far)
    expect(range.max).toBeGreaterThanOrEqual(range.min)
  })
})

describe('slider and prices', () => {
  const range = { min: 90, max: 110 }
  it('maps a position to a price on the tick and back', () => {
    expect(priceAt(0.5, range, 0.01)).toBe(100)
    expect(priceAt(2, range, 0.01)).toBe(110)
    expect(fractionOf(95, range)).toBe(0.25)
    expect(fractionOf(200, range)).toBe(1)
  })
  it('snaps floats to the tick', () => {
    expect(snap(2.2999999999, 0.01)).toBe(2.3)
    expect(snap(3.57, 0.05)).toBe(3.55)
  })
  it('measures the percent from the average, signed as the price moved', () => {
    expect(percentOf(95, 100)).toBe(-5)
    expect(percentOf(112, 100)).toBeCloseTo(12)
    expect(priceFromPercent(-5, 100, 0.01)).toBe(95)
  })
})

describe('legResult', () => {
  it('is what a long wins and loses', () => {
    expect(legResult(110, long)).toBe(100)
    expect(legResult(95, long)).toBe(-50)
  })
  it('is reversed for a short', () => {
    expect(legResult(105, short)).toBe(-50)
    expect(legResult(90, short)).toBe(100)
  })
  it('counts an option contract as 100', () => {
    expect(legResult(4.6, call)).toBeCloseTo(200)
  })
})

describe('legRefusal', () => {
  it('accepts a long stop a tick under the market and refuses the market itself', () => {
    expect(legRefusal('stop', 101.49, long)).toBeNull()
    expect(legRefusal('stop', 101.5, long)).toBe('A stop must be below the market')
  })
  it('refuses a take profit under the market', () => {
    expect(legRefusal('take_profit', 101, long)).toBe('A take profit must be above the market')
  })
  it('puts a short stop above the market', () => {
    expect(legRefusal('stop', 101, short)).toBeNull()
    expect(legRefusal('stop', 98, short)).toBe('A stop must be above the market')
  })
  it('asks for a price', () => {
    expect(legRefusal('stop', Number.NaN, long)).toBe('Enter a price')
  })
})

describe('startPrice and distances', () => {
  it('starts a long stop under the average and a take profit over it', () => {
    expect(startPrice('stop', 5, long)).toBe(95)
    expect(startPrice('take_profit', 10, long)).toBe(110)
  })
  it('starts a short stop over the average and a take profit under it', () => {
    expect(startPrice('stop', 5, short)).toBe(105)
    expect(startPrice('take_profit', 10, short)).toBe(90)
  })
  it('is held in the range when the market has moved past it', () => {
    expect(startPrice('stop', 5, { ...long, last: 94 })).toBe(93.99)
  })
  it('turns a price back into the distance kept', () => {
    expect(distanceOf('stop', 95, long)).toBe(5)
    expect(distanceOf('take_profit', 110, long)).toBe(10)
    expect(distanceOf('stop', 105, short)).toBe(5)
    expect(distanceOf('take_profit', 90, short)).toBe(10)
  })
})

describe('readRemembered', () => {
  it('falls back to the defaults', () => {
    expect(readRemembered(undefined)).toEqual(DEFAULTS)
    expect(readRemembered({ share: { stop: -1, take_profit: 'x' } })).toEqual(DEFAULTS)
  })
  it('keeps what is a positive number', () => {
    expect(readRemembered({ option: { stop: 20 } }).option).toEqual({ stop: 20, take_profit: 50 })
  })
})

describe('formats and context', () => {
  it('signs percents and dollars', () => {
    expect(formatPercent(12)).toBe('+12.0%')
    expect(formatPercent(-5)).toBe('−5.0%')
    expect(formatResult(1200)).toBe('+$1,200')
    expect(formatResult(-45)).toBe('−$45')
  })
  it('reads the context from a row and the preview', () => {
    const ctx = contextOf({ qty: -3, sec_type: 'OPT' }, { average: 2, last: 1.5, tick: 0.01, option: true })
    expect(ctx).toMatchObject({ long: false, size: 3, multiplier: 100, average: 2 })
  })
})
