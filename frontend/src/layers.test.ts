import { afterEach, describe, expect, test, vi } from 'vitest'
import { loadLayers, saveLayers, type Layers } from './layers.ts'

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

const AT_FIRST: Layers = {
  map: true,
  bubbles: true,
  kinds: { buy: true, sell: true, mid: true, off: true },
  bubblePercentile: 0.99,
  mapFloor: 0.1,
  mapMode: 'walls',
  wallFloor: 0.6,
  wallSeconds: 60,
}

describe('the layers kept in the browser', () => {
  test('come back as they were left', () => {
    stubStorage({})
    const layers: Layers = {
      map: false,
      bubbles: true,
      kinds: { buy: true, sell: false, mid: true, off: false },
      bubblePercentile: 0.95,
      mapFloor: 0.3,
      mapMode: 'points',
      wallFloor: 0.8,
      wallSeconds: 15,
    }
    saveLayers(layers)
    expect(loadLayers()).toEqual(layers)
  })

  test('as at first with nothing kept', () => {
    stubStorage({})
    expect(loadLayers()).toEqual(AT_FIRST)
  })

  test('what was kept from before a setting existed keeps its value, the rest as at first', () => {
    stubStorage({ 'trade-gamma.liquidity-layers': '{"bubbles":false}' })
    expect(loadLayers()).toEqual({ ...AT_FIRST, bubbles: false })
    stubStorage({ 'trade-gamma.liquidity-layers': '{"map":false,"bubbles":true}' })
    expect(loadLayers()).toEqual({ ...AT_FIRST, map: false })
    // Kept before the walls: the map shows them
    stubStorage({ 'trade-gamma.liquidity-layers': '{"mapFloor":0.3}' })
    expect(loadLayers()).toEqual({ ...AT_FIRST, mapFloor: 0.3 })
  })

  test('a value that is not one of its choices is as at first', () => {
    stubStorage({
      'trade-gamma.liquidity-layers':
        '{"bubblePercentile":0.5,"mapFloor":"x","kinds":{"buy":1},"mapMode":"dots","wallFloor":0.5,"wallSeconds":45}',
    })
    expect(loadLayers()).toEqual(AT_FIRST)
  })

  test('as at first if what was kept is not layers', () => {
    stubStorage({ 'trade-gamma.liquidity-layers': '[1' })
    expect(loadLayers()).toEqual(AT_FIRST)
    stubStorage({ 'trade-gamma.liquidity-layers': '{"bubbles":"no"}' })
    expect(loadLayers()).toEqual(AT_FIRST)
  })

  test('as at first, and nothing fails, if the browser keeps nothing', () => {
    stubStorage('throws')
    expect(loadLayers()).toEqual(AT_FIRST)
    expect(() => saveLayers(AT_FIRST)).not.toThrow()
  })
})
