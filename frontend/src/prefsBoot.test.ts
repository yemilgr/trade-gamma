import { afterEach, describe, expect, it, vi } from 'vitest'
import { prefs } from './prefs.ts'
import { loadPrefs } from './prefsBoot.ts'

afterEach(() => vi.unstubAllGlobals())

const into = () => ({ textContent: '', className: '' }) as HTMLElement

describe('the page start', () => {
  it('imports the old localStorage after the backend is read and before it goes on, laying it in the cache', async () => {
    const order: string[] = []
    const load = vi.spyOn(prefs, 'load').mockImplementation(async () => void order.push('load'))
    const migrate = vi.fn(async () => {
      order.push('migrate')
      return { layout: { version: 3 } }
    })

    await loadPrefs(into(), async () => {}, migrate)
    order.push('mounted')

    expect(order).toEqual(['load', 'migrate', 'mounted'])
    expect(prefs.get('layout')).toEqual({ version: 3 })
    load.mockRestore()
    prefs.seed({})
  })

  it('does not import while the backend cannot be read', async () => {
    let answers = 0
    const load = vi.spyOn(prefs, 'load').mockImplementation(async () => {
      if (++answers < 3) throw new Error('down')
    })
    const migrate = vi.fn(async () => ({}))
    const waits: number[] = []

    await loadPrefs(into(), async (ms) => void waits.push(ms), migrate)

    expect(waits).toHaveLength(2)
    expect(migrate).toHaveBeenCalledTimes(1)
    load.mockRestore()
  })

  it('tells the user while the backend does not answer, and clears it after', async () => {
    const root = into()
    const seen: string[] = []
    let answers = 0
    const load = vi.spyOn(prefs, 'load').mockImplementation(async () => {
      if (++answers < 2) throw new Error('down')
    })
    await loadPrefs(
      root,
      async () => void seen.push(root.textContent ?? ''),
      async () => ({}),
    )
    expect(seen).toEqual(["Can't reach the backend — trying again…"])
    expect(root.textContent).toBe('')
    // The notice's style must not stay on the element React mounts into
    expect(root.className).toBe('')
    load.mockRestore()
  })
})

describe('the theme copy for the page start', () => {
  function stubStorage() {
    const copy = new Map<string, string>()
    vi.stubGlobal('localStorage', { setItem: (k: string, v: string) => void copy.set(k, v) })
    return copy
  }

  it('is made from the backend\'s theme, which wins over what the browser had', async () => {
    const copy = stubStorage()
    copy.set('trade-gamma.theme', 'slate')
    const load = vi.spyOn(prefs, 'load').mockImplementation(async () => prefs.seed({ theme: 'daylight' }))
    await loadPrefs(into(), async () => {}, async () => ({}))
    expect(copy.get('trade-gamma.theme')).toBe('daylight')
    load.mockRestore()
  })

  it('is made from the theme just imported', async () => {
    const copy = stubStorage()
    const load = vi.spyOn(prefs, 'load').mockImplementation(async () => prefs.seed({}))
    await loadPrefs(into(), async () => {}, async () => ({ theme: 'mono' }))
    expect(copy.get('trade-gamma.theme')).toBe('mono')
    load.mockRestore()
  })

  it('is left as it is when no theme is kept anywhere', async () => {
    const copy = stubStorage()
    const load = vi.spyOn(prefs, 'load').mockImplementation(async () => prefs.seed({}))
    await loadPrefs(into(), async () => {}, async () => ({}))
    expect(copy.size).toBe(0)
    load.mockRestore()
  })
})
