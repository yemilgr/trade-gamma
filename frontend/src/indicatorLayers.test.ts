import { afterEach, describe, expect, test, vi } from 'vitest'
import {
  indicatorLayersOf,
  loadIndicatorLayers,
  saveIndicatorLayers,
  type IndicatorLayers,
} from './indicatorLayers.ts'
import { stubStorage } from './prefsTestStorage.ts'

afterEach(() => vi.unstubAllGlobals())


const ALL_OFF: IndicatorLayers = {
  vwap: false,
  vwapBand: false, cvd: false, rvol: false,
  ema9: false,
  ema21: false,
  emaCloud: false,
  sma20: false,
  sma50: false,
  sma200: false,
  previousDay: false,
  premarketRange: false,
  openingRange: false,
  atr: false,
}

describe('the indicators kept in the browser', () => {
  test('come back as they were left', () => {
    stubStorage({})
    const layers: IndicatorLayers = {
      vwap: true,
      vwapBand: false, cvd: false, rvol: false,
      ema9: true,
      ema21: true,
      emaCloud: false,
      sma20: true,
      sma50: false,
      sma200: true,
      previousDay: false,
      premarketRange: false,
      openingRange: false,
      atr: false,
    }
    saveIndicatorLayers(layers)
    expect(loadIndicatorLayers()).toEqual(layers)
  })

  test('the VWAP off if it was never kept, as before it existed', () => {
    stubStorage({ 'trade-gamma.indicators': '{"sma20":true,"sma50":false,"sma200":true}' })
    expect(loadIndicatorLayers()).toEqual({
      ...ALL_OFF,
      sma20: true,
      sma200: true,
      previousDay: false,
      premarketRange: false,
      openingRange: false,
      atr: false,
    })
  })

  test('the previous day on if PDH or PDL was, from when each had a switch', () => {
    expect(indicatorLayersOf({ pdl: true })).toEqual({ ...ALL_OFF, previousDay: true })
    expect(indicatorLayersOf({ pdh: true, previousDay: false })).toEqual(ALL_OFF)
  })

  test('all off with nothing kept', () => {
    stubStorage({})
    expect(loadIndicatorLayers()).toEqual(ALL_OFF)
  })

  test('one kept with no valid value is off', () => {
    stubStorage({ 'trade-gamma.indicators': '{"sma20":true,"sma50":"yes"}' })
    expect(loadIndicatorLayers()).toEqual({ ...ALL_OFF, sma20: true })
  })

  test('all off if what was kept is unreadable', () => {
    stubStorage({ 'trade-gamma.indicators': '[1' })
    expect(loadIndicatorLayers()).toEqual(ALL_OFF)
    stubStorage({ 'trade-gamma.indicators': 'true' })
    expect(loadIndicatorLayers()).toEqual(ALL_OFF)
  })

  test('all off, and nothing fails, if the browser keeps nothing', () => {
    stubStorage('throws')
    expect(loadIndicatorLayers()).toEqual(ALL_OFF)
    expect(() => saveIndicatorLayers(ALL_OFF)).not.toThrow()
  })
})
