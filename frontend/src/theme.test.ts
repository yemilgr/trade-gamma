import { afterEach, describe, expect, test, vi } from 'vitest'
import html from '../index.html?raw'
import { DEFAULT_THEME, loadTheme, saveTheme, themeOf, THEMES } from './theme.ts'

// A localStorage that keeps what it's given, or throws as a private window's may
function stubStorage(throws = false) {
  const kept = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => {
      if (throws) throw new Error('blocked')
      return kept.get(key) ?? null
    },
    setItem: (key: string, value: string) => {
      if (throws) throw new Error('blocked')
      kept.set(key, value)
    },
  })
  return kept
}

afterEach(() => vi.unstubAllGlobals())

describe('themeOf', () => {
  test('a valid id is that theme', () => {
    expect(themeOf('midnight').id).toBe('midnight')
  })

  test('anything else is Midnight', () => {
    for (const value of ['gone', null, undefined, 3, {}]) expect(themeOf(value).id).toBe('midnight')
    expect(DEFAULT_THEME).toBe('midnight')
  })
})

describe('loadTheme / saveTheme', () => {
  test('what is saved is read', () => {
    const kept = stubStorage()
    saveTheme('midnight')
    expect(kept.get('trade-gamma.theme')).toBe('midnight')
    expect(loadTheme()).toBe('midnight')
  })

  test('nothing kept, or a value that is no theme, is Midnight', () => {
    const kept = stubStorage()
    expect(loadTheme()).toBe('midnight')
    kept.set('trade-gamma.theme', 'gone')
    expect(loadTheme()).toBe('midnight')
  })

  test('a storage that throws gives Midnight and breaks nothing', () => {
    stubStorage(true)
    expect(loadTheme()).toBe('midnight')
    expect(() => saveTheme('midnight')).not.toThrow()
  })
})

describe('THEMES', () => {
  test('the ids index.html knows are the ones here', () => {
    const list = /var themes = \[([^\]]*)\]/.exec(html)![1]
    const ids = [...list.matchAll(/'([^']+)'/g)].map((match) => match[1])
    expect(ids).toEqual(THEMES.map(({ id }) => id))
  })

  test('each has a name and a ramp of four stops, the last opaque', () => {
    for (const theme of THEMES) {
      expect(theme.name).not.toBe('')
      expect(theme.ramp).toHaveLength(4)
      expect(theme.ramp[3][3]).toBe(1)
    }
  })
})
