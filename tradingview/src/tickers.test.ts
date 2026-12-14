import { describe, expect, it } from 'vitest'
import type { GexState, Request } from './protocol'
import { Tickers } from './tickers'

/** Tickers whose questions are answered by hand */
function setup() {
  const asked: { request: Request; answer: (state: GexState) => Promise<void> }[] = []
  let changes = 0
  const tickers = new Tickers(
    (request) =>
      new Promise((resolve) => {
        asked.push({
          request,
          answer: async (state) => {
            resolve(state)
            await Promise.resolve()
          },
        })
      }),
    () => changes++,
  )
  return { tickers, asked, changes: () => changes }
}

const waiting: GexState = { kind: 'waiting', ib: 'connected' }

describe('Tickers', () => {
  it('asks once about each new ticker, however many charts have it', () => {
    const { tickers, asked } = setup()
    tickers.keep(['SPY', 'SPY', 'QQQ'])
    tickers.keep(['SPY', 'QQQ'])
    expect(asked.map(({ request }) => request)).toEqual([
      { type: 'state', ticker: 'SPY' },
      { type: 'state', ticker: 'QQQ' },
    ])
  })

  it('keeps the answer and tells of it', async () => {
    const { tickers, asked, changes } = setup()
    tickers.keep(['SPY'])
    await asked[0].answer(waiting)
    expect(tickers.get('SPY')?.state).toEqual(waiting)
    expect(changes()).toBe(1)
  })

  it('drops the answer for a ticker no chart has any more, even if one has it again', async () => {
    const { tickers, asked, changes } = setup()
    tickers.keep(['SPY'])
    tickers.keep([])
    tickers.keep(['SPY'])
    await asked[0].answer(waiting)
    expect(tickers.get('SPY')?.state).toBeUndefined()
    expect(changes()).toBe(0)
  })

  it('asks about every ticker kept on refreshAll', () => {
    const { tickers, asked } = setup()
    tickers.keep(['SPY', 'QQQ'])
    tickers.refreshAll()
    expect(asked).toHaveLength(4)
  })

  it('loads a ticker once at a time', async () => {
    const { tickers, asked } = setup()
    tickers.keep(['SPY'])
    void tickers.load('SPY')
    void tickers.load('SPY')
    expect(tickers.get('SPY')?.loading).toBe(true)
    expect(asked.map(({ request }) => request.type)).toEqual(['state', 'load'])
    await asked[1].answer(waiting)
    expect(tickers.get('SPY')).toEqual({ loading: false, state: waiting })
  })

  it("keeps why loading failed, and the state it had", async () => {
    const { tickers, asked } = setup()
    tickers.keep(['SPY'])
    await asked[0].answer(waiting)
    void tickers.load('SPY')
    await asked[1].answer({ kind: 'error', message: 'IB is down' })
    expect(tickers.get('SPY')).toEqual({ loading: false, state: waiting, loadError: 'IB is down' })
  })
})
