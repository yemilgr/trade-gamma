import { describe, expect, it } from 'vitest'
import { intervalOf, isVisibleOn, visibilityOf } from './intervals'

const all = visibilityOf(undefined)

describe('intervalOf', () => {
  it("reads TradingView's resolutions", () => {
    expect(intervalOf('1')).toEqual({ unit: 'minutes', count: 1 })
    expect(intervalOf('45')).toEqual({ unit: 'minutes', count: 45 })
    expect(intervalOf('60')).toEqual({ unit: 'hours', count: 1 })
    expect(intervalOf('240')).toEqual({ unit: 'hours', count: 4 })
    expect(intervalOf('D')).toEqual({ unit: 'days', count: 1 })
    expect(intervalOf('1D')).toEqual({ unit: 'days', count: 1 })
    expect(intervalOf('2W')).toEqual({ unit: 'weeks', count: 2 })
    expect(intervalOf('12M')).toEqual({ unit: 'months', count: 12 })
    expect(intervalOf('30S')).toEqual({ unit: 'seconds', count: 30 })
    expect(intervalOf('100T')).toEqual({ unit: 'ticks', count: 100 })
    expect(intervalOf('10R')).toEqual({ unit: 'ranges', count: 10 })
  })

  it('gives nothing for what it cannot read', () => {
    expect(intervalOf('')).toBeNull()
    expect(intervalOf('1H')).toBeNull()
    expect(intervalOf('abc')).toBeNull()
  })
})

describe('visibilityOf', () => {
  it('shows every interval when nothing was stored', () => {
    expect(all.minutes).toEqual({ on: true, from: 1, to: 59 })
    expect(all.days).toEqual({ on: true, from: 1, to: 366 })
    expect(all.ticks).toEqual({ on: true, from: 0, to: 0 })
  })

  it('keeps what was stored', () => {
    const stored = { ...all, minutes: { on: true, from: 5, to: 15 }, days: { on: false, from: 1, to: 1 } }
    expect(visibilityOf(stored)).toEqual(stored)
  })

  it('takes each missing or malformed field from the defaults', () => {
    expect(visibilityOf({ minutes: { on: 'no', from: '5' }, hours: null, days: { on: false } })).toEqual({
      ...all,
      days: { on: false, from: 1, to: 366 },
    })
  })

  it("brings the numbers into the unit's bounds, in order", () => {
    expect(visibilityOf({ minutes: { on: true, from: 0, to: 500 } }).minutes).toEqual({ on: true, from: 1, to: 59 })
    expect(visibilityOf({ minutes: { on: true, from: 4.6, to: 2 } }).minutes).toEqual({ on: true, from: 5, to: 5 })
  })
})

describe('isVisibleOn', () => {
  const some = visibilityOf({ minutes: { on: true, from: 5, to: 15 }, days: { on: false }, ticks: { on: false } })

  it("shows the unit's range, both ends in", () => {
    expect(['3', '5', '15', '30'].map((resolution) => isVisibleOn(resolution, some))).toEqual([false, true, true, false])
  })

  it('takes hours apart from minutes', () => {
    expect(isVisibleOn('60', some)).toBe(true)
    expect(isVisibleOn('240', some)).toBe(true)
  })

  it('hides a unit switched off', () => {
    expect(isVisibleOn('1D', some)).toBe(false)
    expect(isVisibleOn('100T', some)).toBe(false)
    expect(isVisibleOn('10R', some)).toBe(true)
  })

  it('shows a chart whose interval cannot be read', () => {
    expect(isVisibleOn(null, some)).toBe(true)
    expect(isVisibleOn('?', some)).toBe(true)
  })
})
