import { afterEach, describe, expect, test, vi } from 'vitest'
import { loadGexLayers, saveGexLayers, type GexLayers } from './gexLayers.ts'

afterEach(() => vi.unstubAllGlobals())

// A localStorage that keeps what it's given, or throws as a private window's may
function stubStorage(store: Record<string, string> | 'throws') {
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => {
      if (store === 'throws') throw new Error('denied')
      return store[key] ?? null
    },
    setItem: (key: string, value: string) => {
      if (store === 'throws') throw new Error('denied')
      store[key] = value
    },
  })
}

const ALL_ON: GexLayers = { bars: true, majors: [true, true], zeroGamma: true, expectedMove: true }

describe('the GEX layers kept in the browser', () => {
  test('come back as they were left', () => {
    stubStorage({})
    const layers: GexLayers = { bars: false, majors: [true, false], zeroGamma: false, expectedMove: true }
    saveGexLayers(layers)
    expect(loadGexLayers()).toEqual(layers)
  })

  test('all on with nothing kept', () => {
    stubStorage({})
    expect(loadGexLayers()).toEqual(ALL_ON)
  })

  test('a layer kept with no value is on', () => {
    stubStorage({ 'trade-gamma.gex-layers': '{"bars":false,"majors":[false]}' })
    expect(loadGexLayers()).toEqual({ ...ALL_ON, bars: false, majors: [false, true] })
  })

  test('all on if what was kept is not layers', () => {
    stubStorage({ 'trade-gamma.gex-layers': '[1' })
    expect(loadGexLayers()).toEqual(ALL_ON)
    stubStorage({ 'trade-gamma.gex-layers': '{"bars":"no","majors":"no"}' })
    expect(loadGexLayers()).toEqual(ALL_ON)
  })

  test('all on, and nothing fails, if the browser keeps nothing', () => {
    stubStorage('throws')
    expect(loadGexLayers()).toEqual(ALL_ON)
    expect(() => saveGexLayers(ALL_ON)).not.toThrow()
  })
})
