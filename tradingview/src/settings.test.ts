import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, metricsLabel, nextMetrics, pressMetric, settingsOf } from './settings'

describe('settingsOf', () => {
  it('takes the defaults when nothing was stored', () => {
    expect(settingsOf(undefined)).toEqual(DEFAULT_SETTINGS)
    expect(settingsOf(null)).toEqual(DEFAULT_SETTINGS)
    expect(settingsOf('OI')).toEqual(DEFAULT_SETTINGS)
  })

  it('keeps what was stored', () => {
    const intervals = { ...DEFAULT_SETTINGS.intervals, days: { on: false, from: 1, to: 5 } }
    const stored = { metric: 'VOL', composite: true, bars: false, firstMajors: true, nextMajors: false, zeroGamma: false, expectedMove: true, theme: 'light', intervals, charts: 'active' }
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

const vol = { metric: 'VOL', composite: false } as const
const oi = { metric: 'OI', composite: false } as const

describe('pressMetric', () => {
  it('adds the other metric, keeping the one the lines are of', () => {
    expect(pressMetric(vol, 'OI')).toEqual({ metric: 'VOL', composite: true })
    expect(pressMetric(oi, 'VOL')).toEqual({ metric: 'VOL', composite: true })
  })

  it('takes the pressed one away when both are on', () => {
    expect(pressMetric({ metric: 'VOL', composite: true }, 'VOL')).toEqual(oi)
    expect(pressMetric({ metric: 'VOL', composite: true }, 'OI')).toEqual(vol)
  })

  it('leaves the only one on', () => {
    expect(pressMetric(vol, 'VOL')).toEqual(vol)
  })
})

describe('nextMetrics', () => {
  it('goes through VOL, OI and both', () => {
    expect(nextMetrics(vol)).toEqual(oi)
    expect(nextMetrics(oi)).toEqual({ metric: 'VOL', composite: true })
    expect(nextMetrics({ metric: 'VOL', composite: true })).toEqual(vol)
    expect(nextMetrics({ metric: 'OI', composite: true })).toEqual(vol)
  })

  it('has a label each', () => {
    expect([vol, oi, { metric: 'OI', composite: true } as const].map(metricsLabel)).toEqual(['VOL', 'OI', 'VOL+OI'])
  })
})
