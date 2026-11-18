import { describe, expect, it, vi } from 'vitest'
import { ApiError } from './api.ts'
import { KEPT_KEYS, KeptState, WRITE_DELAY_MS, isKeptKey, type Deps, type KeptKey } from './prefs.ts'

// A clock the test moves, and a backend it can make fail
function setup(kept: Record<string, unknown> = {}) {
  const writes: [KeptKey, unknown][] = []
  const timers = new Map<number, { run: () => void; at: number }>()
  let now = 0
  let next = 1
  const backend = { kept: kept as Record<string, unknown> | null, failWith: null as unknown, gate: null as Promise<void> | null }
  const deps: Deps = {
    fetchAll: async () => {
      if (!backend.kept) throw new Error('down')
      return { ...backend.kept }
    },
    write: async (key, value) => {
      if (backend.gate) await backend.gate
      if (backend.failWith) throw backend.failWith
      writes.push([key, value])
    },
    setTimer: (run, ms) => {
      const id = next++
      timers.set(id, { run, at: now + ms })
      return id
    },
    clearTimer: (timer) => void timers.delete(timer as number),
  }
  const state = new KeptState(deps)
  return {
    state,
    writes,
    backend,
    async advance(ms: number) {
      now += ms
      for (const [id, timer] of [...timers]) {
        if (timer.at <= now) {
          timers.delete(id)
          timer.run()
        }
      }
      // The writes the timers started, sent
      await new Promise((done) => setTimeout(done, 0))
    },
  }
}

describe('the keys', () => {
  it('are the thirteen the backend keeps', () => {
    expect(KEPT_KEYS).toHaveLength(13)
    expect(isKeptKey('layout')).toBe(true)
    expect(isKeptKey('nope')).toBe(false)
  })
})

describe('load, get and set', () => {
  it('fills the cache from the backend, and set is seen at once', async () => {
    const { state } = setup({ theme: 'dark', recents: ['SPY'] })
    expect(state.get('theme')).toBeUndefined()
    await state.load()
    expect(state.get('theme')).toBe('dark')
    expect(state.get('layout')).toBeUndefined()
    state.set('theme', 'light')
    expect(state.get('theme')).toBe('light')
  })

  it('notifies the subscribers of each change, until they stop', async () => {
    const { state } = setup()
    const listener = vi.fn()
    const stop = state.subscribe(listener)
    state.set('theme', 'dark')
    expect(listener).toHaveBeenCalledTimes(1)
    stop()
    state.set('theme', 'light')
    expect(listener).toHaveBeenCalledTimes(1)
  })
})

describe('writes', () => {
  it('send one write per key once its changes pause', async () => {
    const { state, writes, advance } = setup()
    state.set('layout', { n: 1 })
    await advance(WRITE_DELAY_MS - 1)
    state.set('layout', { n: 2 })
    await advance(WRITE_DELAY_MS - 1)
    state.set('layout', { n: 3 })
    expect(writes).toEqual([])
    await advance(1)
    expect(writes).toEqual([])
    await advance(WRITE_DELAY_MS)
    expect(writes).toEqual([['layout', { n: 3 }]])
    expect(state.waiting).toBe(false)
  })

  it('send each key changed, in the order they changed', async () => {
    const { state, writes, advance } = setup()
    state.set('theme', 'dark')
    state.set('interval', '5m')
    await advance(WRITE_DELAY_MS)
    expect(writes).toEqual([
      ['theme', 'dark'],
      ['interval', '5m'],
    ])
  })

  it('send a removed key as forgotten', async () => {
    const { state, writes, advance } = setup({ theme: 'dark' })
    await state.load()
    state.remove('theme')
    expect(state.get('theme')).toBeUndefined()
    await advance(WRITE_DELAY_MS)
    expect(writes).toEqual([['theme', undefined]])
  })

  it('send again a key that changed while its write was on the way', async () => {
    const { state, writes, backend, advance } = setup()
    let open = () => {}
    backend.gate = new Promise<void>((resolve) => (open = resolve))
    state.set('layout', 1)
    const sending = advance(WRITE_DELAY_MS)
    state.set('layout', 2)
    backend.gate = null
    open()
    await sending
    await advance(WRITE_DELAY_MS)
    expect(writes.at(-1)).toEqual(['layout', 2])
    expect(state.waiting).toBe(false)
  })
})

describe('a backend that fails', () => {
  it('leaves the change waiting and unsaved, and the next flush sends it', async () => {
    const { state, writes, backend, advance } = setup()
    const listener = vi.fn()
    state.subscribe(listener)
    backend.failWith = new ApiError(502, 'Bad Gateway')
    state.set('theme', 'dark')
    await advance(WRITE_DELAY_MS)
    expect(state.unsaved).toBe(true)
    expect(state.waiting).toBe(true)
    expect(state.get('theme')).toBe('dark')

    backend.failWith = null
    await state.flush()
    expect(writes).toEqual([['theme', 'dark']])
    expect(state.unsaved).toBe(false)
    expect(state.waiting).toBe(false)
    expect(listener).toHaveBeenCalled()
  })

  it('drops a change the backend refuses for good, and goes on with the rest', async () => {
    const { state, writes, backend, advance } = setup()
    backend.failWith = new ApiError(413, 'Value too large')
    state.set('layout', 'huge')
    await advance(WRITE_DELAY_MS)
    expect(state.waiting).toBe(false)
    expect(state.unsaved).toBe(false)
    backend.failWith = null
    state.set('theme', 'dark')
    await advance(WRITE_DELAY_MS)
    expect(writes).toEqual([['theme', 'dark']])
  })

  it('treats a network failure like a down backend', async () => {
    const { state, backend, advance } = setup()
    backend.failWith = new TypeError('Failed to fetch')
    state.set('theme', 'dark')
    await advance(WRITE_DELAY_MS)
    expect(state.unsaved).toBe(true)
  })
})

describe('what the other pages keep', () => {
  it('is laid in the cache and told, and null forgets the key', () => {
    const { state } = setup()
    const listener = vi.fn()
    state.subscribe(listener)
    state.hear('theme', 'dark')
    expect(state.get('theme')).toBe('dark')
    state.hear('theme', null)
    expect(state.get('theme')).toBeUndefined()
    expect(listener).toHaveBeenCalledTimes(2)
  })

  it('does not overwrite what waits here, which is newer', () => {
    const { state } = setup()
    state.set('theme', 'light')
    state.hear('theme', 'dark')
    expect(state.get('theme')).toBe('light')
  })

  it('ignores a key the page does not know', () => {
    const { state } = setup()
    const listener = vi.fn()
    state.subscribe(listener)
    state.hear('nope', 1)
    expect(listener).not.toHaveBeenCalled()
  })
})

describe('refresh, when the backend is back', () => {
  it('reads again what the others kept, except what waits, and sends what waits', async () => {
    const { state, writes, backend } = setup({ theme: 'dark', interval: '1m' })
    await state.load()
    backend.kept = { theme: 'light', interval: '15m', recents: ['QQQ'] }
    state.set('interval', '5m')
    await state.refresh()
    expect(state.get('theme')).toBe('light')
    expect(state.get('recents')).toEqual(['QQQ'])
    expect(state.get('interval')).toBe('5m')
    expect(writes).toEqual([['interval', '5m']])
  })

  it('leaves everything as it was if the backend cannot be asked', async () => {
    const { state, backend } = setup({ theme: 'dark' })
    await state.load()
    backend.kept = null
    await state.refresh()
    expect(state.get('theme')).toBe('dark')
  })
})

describe('seed', () => {
  it('fills the cache for a test and never sends anything', async () => {
    const { state, writes, advance } = setup()
    state.seed({ theme: 'dark' })
    state.set('interval', '5m')
    await advance(WRITE_DELAY_MS * 2)
    expect(state.get('theme')).toBe('dark')
    expect(state.get('interval')).toBe('5m')
    expect(writes).toEqual([])
  })
})

describe('set with the value the cache already has', () => {
  it('does nothing: nothing is sent, nobody is told', async () => {
    const { state, writes, advance } = setup({ layout: { n: 1, list: [1, 2] } })
    await state.load()
    const listener = vi.fn()
    state.subscribe(listener)
    // The same value, as a new object, as a page lays what another sent in its state and saves it back
    state.set('layout', { n: 1, list: [1, 2] })
    await advance(WRITE_DELAY_MS * 2)
    expect(writes).toEqual([])
    expect(state.waiting).toBe(false)
    expect(listener).not.toHaveBeenCalled()
  })

  it('does nothing for a key already forgotten', async () => {
    const { state, writes, advance } = setup()
    state.remove('theme')
    await advance(WRITE_DELAY_MS * 2)
    expect(writes).toEqual([])
  })
})

describe('subscribeRemote', () => {
  it('tells the key of a change another page made, not of this page\'s own', () => {
    const { state } = setup()
    const heard: string[] = []
    state.subscribeRemote((key) => heard.push(key))
    state.set('theme', 'dark')
    state.hear('layout', { n: 1 })
    state.hear('layout', null)
    expect(heard).toEqual(['layout', 'layout'])
  })

  it('does not tell of a change heard for a key that waits here, or one that changes nothing', () => {
    const { state } = setup()
    const heard: string[] = []
    state.subscribeRemote((key) => heard.push(key))
    state.set('theme', 'light')
    state.hear('theme', 'dark')
    state.hear('interval', '5m')
    state.hear('interval', '5m')
    expect(heard).toEqual(['interval'])
  })

  it('tells of the keys a refresh changed, and only those', async () => {
    const { state, backend } = setup({ theme: 'dark', interval: '1m' })
    await state.load()
    const heard: string[] = []
    state.subscribeRemote((key) => heard.push(key))
    backend.kept = { theme: 'dark', interval: '15m', recents: ['QQQ'] }
    await state.refresh()
    expect(heard.sort()).toEqual(['interval', 'recents'])
  })

  it('stops when told to', () => {
    const { state } = setup()
    const heard: string[] = []
    const stop = state.subscribeRemote((key) => heard.push(key))
    stop()
    state.hear('theme', 'dark')
    expect(heard).toEqual([])
  })
})

describe('adopt', () => {
  it('lays in the cache a value the backend has already, and sends nothing', async () => {
    const { state, writes, advance } = setup()
    const listener = vi.fn()
    state.subscribe(listener)
    state.adopt('settings', { version: 1, overrides: { ib_host: 'h' } })
    await advance(WRITE_DELAY_MS * 2)
    expect(state.get('settings')).toEqual({ version: 1, overrides: { ib_host: 'h' } })
    expect(writes).toEqual([])
    expect(state.waiting).toBe(false)
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('drops what waited for that key, which the adopted value replaces', async () => {
    const { state, writes, backend, advance } = setup()
    backend.failWith = new ApiError(502, 'Bad Gateway')
    state.set('settings', { version: 1, overrides: { a: 1 } })
    await advance(WRITE_DELAY_MS)
    expect(state.isWaiting('settings')).toBe(true)

    backend.failWith = null
    state.adopt('settings', { version: 1, overrides: {} })
    expect(state.isWaiting('settings')).toBe(false)
    expect(state.unsaved).toBe(false)
    await advance(WRITE_DELAY_MS * 2)
    expect(writes).toEqual([])
  })

  it('does not tell the remote subscribers: it is this page that chose it', () => {
    const { state } = setup()
    const heard: string[] = []
    state.subscribeRemote((key) => heard.push(key))
    state.adopt('settings', { version: 1, overrides: {} })
    expect(heard).toEqual([])
  })
})

describe('isWaiting', () => {
  it('tells whether this key waits to be sent', async () => {
    const { state, advance } = setup()
    expect(state.isWaiting('theme')).toBe(false)
    state.set('theme', 'dark')
    expect(state.isWaiting('theme')).toBe(true)
    expect(state.isWaiting('layout')).toBe(false)
    await advance(WRITE_DELAY_MS)
    expect(state.isWaiting('theme')).toBe(false)
  })
})
