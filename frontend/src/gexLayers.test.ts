import { afterEach, describe, expect, test, vi } from 'vitest'
import { loadGexLayers, pressMetric, saveGexLayers, type GexLayers } from './gexLayers.ts'
import { stubStorage } from './prefsTestStorage.ts'

afterEach(() => vi.unstubAllGlobals())

// Every layer on, but the composite bars, off at first
const AT_FIRST: GexLayers = {
  bars: true,
  composite: false,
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

  test('as at first, and nothing fails, if the browser keeps nothing', () => {
    stubStorage('throws')
    expect(loadGexLayers()).toEqual(AT_FIRST)
    expect(() => saveGexLayers(AT_FIRST)).not.toThrow()
  })
})

describe('the metric buttons', () => {
  test('the other metric joins the chosen one, which stays the chosen one', () => {
    expect(pressMetric('VOL', false, 'OI')).toEqual({ metric: 'VOL', composite: true })
    expect(pressMetric('OI', false, 'VOL')).toEqual({ metric: 'OI', composite: true })
  })

  test('with both, the one pressed goes and the other is left', () => {
    expect(pressMetric('VOL', true, 'VOL')).toEqual({ metric: 'OI', composite: false })
    expect(pressMetric('VOL', true, 'OI')).toEqual({ metric: 'VOL', composite: false })
    expect(pressMetric('OI', true, 'OI')).toEqual({ metric: 'VOL', composite: false })
  })

  test('the only one pressed stays', () => {
    expect(pressMetric('OI', false, 'OI')).toEqual({ metric: 'OI', composite: false })
  })
})
