import { describe, expect, it, vi } from 'vitest'
import { prefs } from './prefs.ts'
import { loadPrefs } from './prefsBoot.ts'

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
