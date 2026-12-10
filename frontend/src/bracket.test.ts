import { describe, expect, it } from 'vitest'
import {
  DEFAULTS,
  distanceOf,
  formatPercent,
  formatResult,
  legRefusal,
  legResult,
  percentOf,
  readRemembered,
  snap,
  type Context,
} from './bracket.ts'

const long: Context = { long: true, size: 10, multiplier: 1, average: 100, last: 101.5, tick: 0.01, option: false }
const short: Context = { ...long, long: false, last: 99 }
const call: Context = { long: true, size: 2, multiplier: 100, average: 3.6, last: 4, tick: 0.01, option: true }

describe('prices and percents', () => {
  it('snaps floats to the tick', () => {
    expect(snap(2.2999999999, 0.01)).toBe(2.3)
    expect(snap(3.57, 0.05)).toBe(3.55)
  })
  it('measures the percent from the average, signed as the price moved', () => {
    expect(percentOf(95, 100)).toBe(-5)
    expect(percentOf(112, 100)).toBeCloseTo(12)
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

describe('distances', () => {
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

describe('formats', () => {
  it('signs percents and dollars', () => {
    expect(formatPercent(12)).toBe('+12.0%')
    expect(formatPercent(-5)).toBe('−5.0%')
    expect(formatResult(1200)).toBe('+$1,200')
    expect(formatResult(-45)).toBe('−$45')
  })
})
