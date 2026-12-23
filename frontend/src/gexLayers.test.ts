import { afterEach, describe, expect, test, vi } from 'vitest'
import { loadGexLayers, pressMetric, saveGexLayers, type GexLayers } from './gexLayers.ts'
import { stubStorage } from './prefsTestStorage.ts'

afterEach(() => vi.unstubAllGlobals())

// Every layer on, but the composite bars, off at first
const AT_FIRST: GexLayers = {
  bars: true,
  composite: false,
  metricOff: false,
  majors: [true, true],
  zeroGamma: true,
  expectedMove: true,
}

describe('the GEX layers kept in the browser', () => {
  test('come back as they were left', () => {
    stubStorage({})
    const layers: GexLayers = {
      bars: false,
      composite: true,
      metricOff: false,
      majors: [true, false],
      zeroGamma: false,
      expectedMove: true,
    }
    saveGexLayers(layers)
    expect(loadGexLayers()).toEqual(layers)
  })

  test('at first with nothing kept', () => {
    stubStorage({})
    expect(loadGexLayers()).toEqual(AT_FIRST)
  })

  test('a layer kept with no value is on', () => {
    stubStorage({ 'trade-gamma.gex-layers': '{"bars":false,"majors":[false]}' })
    expect(loadGexLayers()).toEqual({ ...AT_FIRST, bars: false, majors: [false, true] })
  })

  test('as at first if what was kept is not layers', () => {
    stubStorage({ 'trade-gamma.gex-layers': '[1' })
    expect(loadGexLayers()).toEqual(AT_FIRST)
    stubStorage({ 'trade-gamma.gex-layers': '{"bars":"no","majors":"no"}' })
    expect(loadGexLayers()).toEqual(AT_FIRST)
  })

  test('composite bars stay off unless what was kept for them is a boolean', () => {
    stubStorage({ 'trade-gamma.gex-layers': '{"composite":"yes"}' })
    expect(loadGexLayers().composite).toBe(false)
    stubStorage({ 'trade-gamma.gex-layers': '{"composite":1}' })
    expect(loadGexLayers().composite).toBe(false)
  })

  test('with both metrics off, never composite', () => {
    stubStorage({ 'trade-gamma.gex-layers': '{"metricOff":true,"composite":true}' })
    expect(loadGexLayers()).toEqual({ ...AT_FIRST, metricOff: true })
  })

  test('as at first, and nothing fails, if the browser keeps nothing', () => {
    stubStorage('throws')
    expect(loadGexLayers()).toEqual(AT_FIRST)
    expect(() => saveGexLayers(AT_FIRST)).not.toThrow()
  })
})

describe('the metric buttons', () => {
  const vol = { metric: 'VOL', composite: false, off: false } as const
  const oi = { metric: 'OI', composite: false, off: false } as const
  const both = { metric: 'VOL', composite: true, off: false } as const

  test('with both, the metric is VOL, whichever was on first', () => {
    expect(pressMetric(vol, 'OI')).toEqual(both)
    expect(pressMetric(oi, 'VOL')).toEqual(both)
  })

  test('with both, the one pressed goes and the other is left', () => {
    expect(pressMetric(both, 'VOL')).toEqual(oi)
    expect(pressMetric(both, 'OI')).toEqual(vol)
  })

  test('the only one on goes off, and the chart keeps it as its metric', () => {
    expect(pressMetric(vol, 'VOL')).toEqual({ ...vol, off: true })
    expect(pressMetric(oi, 'OI')).toEqual({ ...oi, off: true })
  })

  test('with both off, the one pressed comes back alone', () => {
    expect(pressMetric({ ...vol, off: true }, 'OI')).toEqual(oi)
    expect(pressMetric({ ...oi, off: true }, 'OI')).toEqual(oi)
    expect(pressMetric({ ...oi, off: true }, 'VOL')).toEqual(vol)
  })
})
