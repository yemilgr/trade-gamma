import { describe, expect, test } from 'vitest'
import { ApiError } from './api.ts'
import { SettingsQueue } from './settingsSync.ts'

describe('SettingsQueue', () => {
  test('sends the overrides, even empty, and has nothing waiting after', async () => {
    const sent: unknown[] = []
    const queue = new SettingsQueue(async (overrides) => void sent.push(overrides))
    expect(await queue.submit({})).toEqual({ unsaved: false, refusal: null })
    expect(sent).toEqual([{}])
    expect(queue.waiting).toBe(false)
  })

  test('a failure other than a refusal leaves them waiting, and a flush sends them again', async () => {
    const sent: unknown[] = []
    let down = true
    const queue = new SettingsQueue(async (overrides) => {
      if (down) throw new ApiError(502, 'Bad Gateway')
      sent.push(overrides)
    })
    expect(await queue.submit({ log_level: 'DEBUG' })).toEqual({ unsaved: true, refusal: null })
    expect(queue.waiting).toBe(true)
    down = false
    expect(await queue.flush()).toEqual({ unsaved: false, refusal: null })
    expect(sent).toEqual([{ log_level: 'DEBUG' }])
  })

  test('a network failure is retried too', async () => {
    const queue = new SettingsQueue(async () => {
      throw new TypeError('Failed to fetch')
    })
    expect((await queue.submit({})).unsaved).toBe(true)
  })

  test('a 4xx refusal is dropped with its field and error, and not retried', async () => {
    let calls = 0
    const queue = new SettingsQueue(async () => {
      calls += 1
      throw new ApiError(422, 'Must be at least 1', 'gex_batch_size')
    })
    expect(await queue.submit({ gex_batch_size: 0 })).toEqual({
      unsaved: false,
      refusal: { field: 'gex_batch_size', error: 'Must be at least 1' },
    })
    expect(queue.waiting).toBe(false)
    expect(await queue.flush()).toEqual({ unsaved: false, refusal: null })
    expect(calls).toBe(1)
  })

  test('a second save while one is on its way replaces what waits: only the last follows', async () => {
    const sent: unknown[] = []
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    const queue = new SettingsQueue(async (overrides) => {
      sent.push(overrides)
      await gate
    })
    const first = queue.submit({ log_level: 'DEBUG' })
    queue.submit({ log_level: 'INFO' })
    const third = queue.submit({ log_level: 'ERROR' })
    release()
    await Promise.all([first, third])
    expect(sent).toEqual([{ log_level: 'DEBUG' }, { log_level: 'ERROR' }])
  })

  test('a save made while another is down replaces what waited', async () => {
    const sent: unknown[] = []
    let down = true
    const queue = new SettingsQueue(async (overrides) => {
      if (down) throw new ApiError(503, 'down')
      sent.push(overrides)
    })
    await queue.submit({ log_level: 'DEBUG' })
    await queue.submit({ log_level: 'ERROR' })
    down = false
    await queue.flush()
    expect(sent).toEqual([{ log_level: 'ERROR' }])
  })
})
