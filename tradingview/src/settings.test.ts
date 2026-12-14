import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, otherMetric, settingsOf } from './settings'

describe('settingsOf', () => {
  it('takes the defaults when nothing was stored', () => {
    expect(settingsOf(undefined)).toEqual(DEFAULT_SETTINGS)
    expect(settingsOf(null)).toEqual(DEFAULT_SETTINGS)
    expect(settingsOf('OI')).toEqual(DEFAULT_SETTINGS)
  })

  it('keeps what was stored', () => {
    const intervals = { ...DEFAULT_SETTINGS.intervals, days: { on: false, from: 1, to: 5 } }
    const stored = { metric: 'OI', bars: false, firstMajors: true, nextMajors: false, zeroGamma: false, expectedMove: true, theme: 'light', intervals, charts: 'active' }
    expect(settingsOf(stored)).toEqual(stored)
  })

  it('takes each missing or malformed field from the defaults', () => {
    expect(settingsOf({ metric: 'GEX', bars: 'no', zeroGamma: false, theme: 'sepia', charts: 2, other: 1 })).toEqual({
      ...DEFAULT_SETTINGS,
      zeroGamma: false,
    })
  })

  it("doesn't change the defaults", () => {
    settingsOf({ bars: false })
    expect(DEFAULT_SETTINGS.bars).toBe(true)
  })
})

describe('otherMetric', () => {
  it('switches VOL and OI', () => {
    expect(otherMetric('VOL')).toBe('OI')
    expect(otherMetric('OI')).toBe('VOL')
  })
})
