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
    expect(anyLayerOn({ bubbles: true })).toBe(true)
    expect(anyLayerOn({ bubbles: false })).toBe(false)
  })

  test('a click turns all off if any is on, else all on', () => {
    expect(toggleAll({ bubbles: true })).toEqual({ bubbles: false })
    expect(toggleAll({ bubbles: false })).toEqual({ bubbles: true })
  })
})

describe('the layers kept in the browser', () => {
  test('come back as they were left', () => {
    stubStorage({})
    saveLayers({ bubbles: false })
    expect(loadLayers()).toEqual({ bubbles: false })
    saveLayers({ bubbles: true })
    expect(loadLayers()).toEqual({ bubbles: true })
  })

  test('all on with nothing kept', () => {
    stubStorage({})
    expect(loadLayers()).toEqual({ bubbles: true })
  })

  test('all on if what was kept is not layers', () => {
    stubStorage({ 'trade-gamma.liquidity-layers': '[1' })
    expect(loadLayers()).toEqual({ bubbles: true })
    stubStorage({ 'trade-gamma.liquidity-layers': '{"bubbles":"no"}' })
    expect(loadLayers()).toEqual({ bubbles: true })
  })

  test('all on, and nothing fails, if the browser keeps nothing', () => {
    stubStorage('throws')
    expect(loadLayers()).toEqual({ bubbles: true })
    expect(() => saveLayers({ bubbles: false })).not.toThrow()
  })
})
