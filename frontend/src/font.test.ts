import { afterEach, describe, expect, test, vi } from 'vitest'
import { applyFont, canvasFont, DEFAULT_FONT, fontFamily, fontOf, loadFont, saveFont } from './font.ts'
import { stubStorage } from './prefsTestStorage.ts'

// The page applyFont dresses: its faces load, or fail to
function stubPage(fails = false) {
  const loaded: string[] = []
  const properties: Record<string, string> = {}
  vi.stubGlobal('document', {
    fonts: {
      load: async (font: string) => {
        if (fails) throw new Error('no face')
        loaded.push(font)
      },
    },
    documentElement: { style: { setProperty: (name: string, value: string) => void (properties[name] = value) } },
  })
  return { loaded, properties }
}

afterEach(async () => {
  stubPage()
  await applyFont(DEFAULT_FONT)
  vi.unstubAllGlobals()
})

describe('fontOf', () => {
  test('a valid id is that font, anything else the system font', () => {
    expect(fontOf('inter').name).toBe('Inter')
    for (const value of ['gone', null, undefined, 3]) expect(fontOf(value).id).toBe('system')
  })
})

describe('loadFont / saveFont', () => {
  test('what is saved is read', () => {
    stubStorage({})
    expect(loadFont()).toBe('system')
    saveFont('roboto')
    expect(loadFont()).toBe('roboto')
  })
})

describe('applyFont', () => {
  test('loads the face and gives its family to the page and the canvas', async () => {
    const { loaded, properties } = stubPage()
    await applyFont('inter')
    expect(loaded).toEqual(["400 12px 'Inter Variable'", "600 12px 'Inter Variable'"])
    expect(properties['--font-ui']).toBe(fontFamily())
    expect(canvasFont(600, 11)).toBe(`600 11px ${fontOf('inter').family}`)
  })

  test('the system font loads nothing', async () => {
    const { loaded } = stubPage()
    await applyFont('system')
    expect(loaded).toEqual([])
  })

  test('a face that fails to load is still applied, over its fallback', async () => {
    stubPage(true)
    await applyFont('plex')
    expect(fontFamily()).toBe(fontOf('plex').family)
  })
})
