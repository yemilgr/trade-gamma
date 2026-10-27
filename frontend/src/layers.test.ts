import { afterEach, describe, expect, test, vi } from 'vitest'
import { anyLayerOn, loadLayers, saveLayers, toggleAll } from './layers.ts'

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

describe('the liquidity button', () => {
  test('is on if any layer is', () => {
    expect(anyLayerOn({ map: true, bubbles: true })).toBe(true)
    expect(anyLayerOn({ map: true, bubbles: false })).toBe(true)
    expect(anyLayerOn({ map: false, bubbles: true })).toBe(true)
    expect(anyLayerOn({ map: false, bubbles: false })).toBe(false)
  })

  test('a click turns both off if either is on, else both on', () => {
    expect(toggleAll({ map: true, bubbles: true })).toEqual({ map: false, bubbles: false })
    expect(toggleAll({ map: false, bubbles: true })).toEqual({ map: false, bubbles: false })
    expect(toggleAll({ map: true, bubbles: false })).toEqual({ map: false, bubbles: false })
    expect(toggleAll({ map: false, bubbles: false })).toEqual({ map: true, bubbles: true })
  })
})

describe('the layers kept in the browser', () => {
  test('come back as they were left', () => {
    stubStorage({})
    saveLayers({ map: false, bubbles: true })
    expect(loadLayers()).toEqual({ map: false, bubbles: true })
    saveLayers({ map: true, bubbles: false })
    expect(loadLayers()).toEqual({ map: true, bubbles: false })
  })

  test('all on with nothing kept', () => {
    stubStorage({})
    expect(loadLayers()).toEqual({ map: true, bubbles: true })
  })

  test('the map is on if the browser kept only the bubbles, from before it existed', () => {
    stubStorage({ 'trade-gamma.liquidity-layers': '{"bubbles":false}' })
    expect(loadLayers()).toEqual({ map: true, bubbles: false })
  })

  test('all on if what was kept is not layers', () => {
    stubStorage({ 'trade-gamma.liquidity-layers': '[1' })
    expect(loadLayers()).toEqual({ map: true, bubbles: true })
    stubStorage({ 'trade-gamma.liquidity-layers': '{"bubbles":"no"}' })
    expect(loadLayers()).toEqual({ map: true, bubbles: true })
  })

  test('all on, and nothing fails, if the browser keeps nothing', () => {
    stubStorage('throws')
    expect(loadLayers()).toEqual({ map: true, bubbles: true })
    expect(() => saveLayers({ map: false, bubbles: false })).not.toThrow()
  })
})
