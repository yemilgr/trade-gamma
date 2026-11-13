import { describe, expect, it } from 'vitest'
import { ApiError } from './api.ts'
import { KEPT_KEYS } from './prefs.ts'
import { MOVED, importLocalStorage } from './prefsMigration.ts'

// A Storage with what the page kept before the kept state, and a backend that records what it was sent
function setup(local: Record<string, string>, kept: Record<string, unknown> = {}) {
  const store = new Map(Object.entries(local))
  const storage = {
    getItem: (key: string) => store.get(key) ?? null,
    removeItem: (key: string) => void store.delete(key),
  }
  const sent: [string, unknown][] = []
  const backend = { fail: null as unknown }
  const put = async (key: string, value: unknown) => {
    if (backend.fail) throw backend.fail
    sent.push([key, value])
  }
  return { storage, store, kept, sent, backend, put }
}

describe('importLocalStorage', () => {
  it('sends each key the backend lacks, parsed, and removes the local copy', async () => {
    const s = setup({
      'trade-gamma.layout': '{"version":3,"charts":[]}',
      'trade-gamma.recents': '["SPY","QQQ"]',
    })
    const imported = await importLocalStorage(s.storage, s.kept, s.put)
    expect(s.sent).toEqual([
      ['layout', { version: 3, charts: [] }],
      ['recents', ['SPY', 'QQQ']],
    ])
    expect(imported).toEqual({ layout: { version: 3, charts: [] }, recents: ['SPY', 'QQQ'] })
    expect([...s.store.keys()]).toEqual([])
  })

  it('takes the theme and the interval as the plain strings they were kept as', async () => {
    const s = setup({ 'trade-gamma.theme': 'dark', 'trade-gamma.interval': '5m' })
    await importLocalStorage(s.storage, s.kept, s.put)
    expect(s.sent).toEqual([
      ['theme', 'dark'],
      ['interval', '5m'],
    ])
  })

  it('keeps the theme in localStorage, for the page start, once imported', async () => {
    const s = setup({ 'trade-gamma.theme': 'dark' })
    await importLocalStorage(s.storage, s.kept, s.put)
    expect(s.store.get('trade-gamma.theme')).toBe('dark')
  })

  it('lets the backend win: a key it holds is not sent, and the local copy goes', async () => {
    const s = setup(
      { 'trade-gamma.layout': '{"version":3}', 'trade-gamma.interval': '1m' },
      { layout: { version: 4 } },
    )
    const imported = await importLocalStorage(s.storage, s.kept, s.put)
    expect(s.sent).toEqual([['interval', '1m']])
    expect(imported).toEqual({ interval: '1m' })
    expect(s.store.has('trade-gamma.layout')).toBe(false)
  })

  it('drops what cannot be read, and goes on', async () => {
    const s = setup({ 'trade-gamma.layout': '{not json', 'trade-gamma.recents': '["SPY"]' })
    await importLocalStorage(s.storage, s.kept, s.put)
    expect(s.sent).toEqual([['recents', ['SPY']]])
    expect(s.store.size).toBe(0)
  })

  it('drops an empty theme or interval', async () => {
    const s = setup({ 'trade-gamma.theme': '', 'trade-gamma.interval': '  ' })
    await importLocalStorage(s.storage, s.kept, s.put)
    expect(s.sent).toEqual([])
  })

  it('drops what the backend refuses for good', async () => {
    const s = setup({ 'trade-gamma.settings': '{"version":1,"overrides":{"nope":1}}' })
    s.backend.fail = new ApiError(422, 'nope is not a setting', 'nope')
    const imported = await importLocalStorage(s.storage, s.kept, s.put)
    expect(imported).toEqual({})
    expect(s.store.size).toBe(0)
  })

  it('keeps the local copy when the backend could not be reached, to try at the next start', async () => {
    const s = setup({ 'trade-gamma.layout': '{"version":3}' })
    s.backend.fail = new TypeError('Failed to fetch')
    const imported = await importLocalStorage(s.storage, s.kept, s.put)
    expect(imported).toEqual({})
    expect(s.store.has('trade-gamma.layout')).toBe(true)
  })

  it('leaves alone what is not the kept state’s, and does nothing with an empty storage', async () => {
    const s = setup({ 'trade-gamma.something-else': '1', unrelated: '2' })
    expect(await importLocalStorage(s.storage, s.kept, s.put)).toEqual({})
    expect(s.sent).toEqual([])
    expect([...s.store.keys()].sort()).toEqual(['trade-gamma.something-else', 'unrelated'])
  })

  it('imports only the keys it is given, leaving the others to their module', async () => {
    const s = setup({ 'trade-gamma.layout': '{"version":3}', 'trade-gamma.recents': '["SPY"]' })
    await importLocalStorage(s.storage, s.kept, s.put, ['recents'])
    expect(s.sent).toEqual([['recents', ['SPY']]])
    expect(s.store.has('trade-gamma.layout')).toBe(true)
  })

  it('does nothing when the storage cannot be read', async () => {
    const s = setup({})
    const broken = {
      getItem: () => {
        throw new Error('blocked')
      },
      removeItem: () => {
        throw new Error('blocked')
      },
    }
    expect(await importLocalStorage(broken, s.kept, s.put)).toEqual({})
  })
})

describe('MOVED', () => {
  it('holds every key whose module reads the kept state: all but the settings, until their window moves', () => {
    expect([...MOVED].sort()).toEqual(KEPT_KEYS.filter((key) => key !== 'settings').sort())
  })
})
