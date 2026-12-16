import { describe, expect, it, vi } from 'vitest'
import { misReading } from './mis.ts'
import { PastInternals } from './pastInternals.ts'
import type { InternalMinute, Internals, MarketMinute } from './types.ts'

// 2026-12-11, 9:30 to 16:00 ET, read days after
const FRIDAY = '2026-12-11'
const THURSDAY = '2026-12-10'
const OPEN = Date.UTC(2026, 11, 11, 14, 30) / 1000
const CLOSE = OPEN + 390 * 60
const LATER = CLOSE + 4 * 86400

const NOTHING: MarketMinute = { tick: null, trin: null, adv: null, dec: null, up_vol: null, down_vol: null }

// A minute whose NYSE score is so much, out of its ADD alone, and whose NASDAQ's is the opposite
function minute(after: number, score: number | null): InternalMinute {
  const add = (of: number) => ({ ...NOTHING, adv: 2000 + of * 10, dec: 2000 - of * 10 })
  return {
    time: OPEN + after * 60,
    NYSE: score === null ? NOTHING : add(score),
    NASDAQ: score === null ? { ...NOTHING, tick: 10 } : add(-score),
  }
}

function internals(minutes: InternalMinute[], more: Partial<Internals> = {}): Internals {
  return { session: FRIDAY, open: OPEN, close: CLOSE, minutes, recorded_from: null, notice: null, ...more }
}

const settled = () => new Promise<void>((done) => setTimeout(done))

/** The store over a backend that has these sessions, by date. */
function storeOf(sessions: Record<string, Internals>, now = () => LATER) {
  const fetch = vi.fn((date: string) =>
    sessions[date] ? Promise.resolve(sessions[date]) : Promise.reject(new Error('down')),
  )
  const past = new PastInternals(fetch, now)
  const scores = (date: string) =>
    past
      .of(date)
      .view()
      ?.session.points.map(({ score }) => score && Math.round(score))
  return { past, asked: () => fetch.mock.calls.map(([date]) => date), scores }
}

describe('the past sessions on the charts', () => {
  it('are each asked for once, however many charts show them', async () => {
    const { past, asked, scores } = storeOf({
      [FRIDAY]: internals([minute(0, 50), minute(1, 20)]),
      [THURSDAY]: internals([minute(0, -30)], { session: THURSDAY }),
    })
    const heard = vi.fn()
    past.of(FRIDAY).subscribe(heard)
    expect(past.of(FRIDAY).view()).toBeNull()
    past.show([FRIDAY, FRIDAY], 'a')
    await settled()
    past.show([THURSDAY, FRIDAY], 'a')
    await settled()
    expect(asked()).toEqual([FRIDAY, THURSDAY])
    expect([scores(FRIDAY), scores(THURSDAY)]).toEqual([[50, 20], [-30]])
    expect(heard.mock.calls).toEqual([[null]])
  })

  it('are asked for again when the backend or IB is back', async () => {
    const { past, asked } = storeOf({ [FRIDAY]: internals([minute(0, 50)]) })
    past.show([FRIDAY], 'a')
    past.show([FRIDAY], 'b')
    expect(asked()).toEqual([FRIDAY, FRIDAY])
  })

  it('are asked for again by themselves after failing to load, not once loaded', async () => {
    const sessions: Record<string, Internals> = {}
    let now = LATER
    const { past, asked, scores } = storeOf(sessions, () => now)
    const heard = vi.fn()
    past.of(FRIDAY).subscribe(heard)
    past.show([FRIDAY], 'a')
    await settled()
    expect([past.of(FRIDAY).failed(), heard.mock.calls]).toEqual([true, [[null]]])
    sessions[FRIDAY] = internals([minute(0, 50)])
    now += 15
    past.look()
    await settled()
    expect([past.of(FRIDAY).failed(), scores(FRIDAY)]).toEqual([false, [50]])
    now += 3600
    past.look()
    expect(asked()).toHaveLength(2)
  })

  it('are let go of once no chart shows them', async () => {
    const { past, asked } = storeOf({ [FRIDAY]: internals([minute(0, 50)]) })
    past.show([FRIDAY], 'a')
    await settled()
    past.show([], 'a')
    expect(past.of(FRIDAY).view()).toBeNull()
    past.show([FRIDAY], 'a')
    expect(asked()).toHaveLength(2)
  })

  it('are scored for the market chosen, with no request when it changes', async () => {
    const { past, asked, scores } = storeOf({
      [FRIDAY]: internals([minute(0, 50)]),
      [THURSDAY]: internals([minute(0, 20)]),
    })
    past.show([FRIDAY], 'a')
    await settled()
    past.setMarket('NASDAQ')
    expect(scores(FRIDAY)).toEqual([-50])
    expect(asked()).toEqual([FRIDAY])
    past.show([FRIDAY, THURSDAY], 'a')
    await settled()
    expect(scores(THURSDAY)).toEqual([-20])
  })
})

describe("a past session's reading", () => {
  const readingOf = async (minutes: InternalMinute[], notice: Internals['notice'] = null) => {
    const { past } = storeOf({ [FRIDAY]: internals(minutes, { notice }) })
    past.show([FRIDAY], 'a')
    await settled()
    return misReading(past.of(FRIDAY).view()!, LATER)
  }

  it('is how it ended, not closed: its last minute with a score', async () => {
    const { state, score } = await readingOf([minute(200, 70), minute(388, -45), minute(389, null)])
    expect([state, score?.text]).toEqual(['BEAR', '−45'])
  })

  it('has no data with no minute', async () => {
    const { state, score, components } = await readingOf([])
    expect([state, score, components.map(({ text }) => text)]).toEqual(['NO DATA', null, ['n/a', 'n/a', 'n/a']])
  })

  it('says in the panel what is missing, or that there are none', async () => {
    expect((await readingOf([minute(389, 20)])).notice).toBeNull()
    expect((await readingOf([])).notice).toBe('No internals from IB')
    expect((await readingOf([minute(389, 20)], 'disconnected')).notice).toBe(
      'Some internals missing: TWS or Gateway disconnected',
    )
    expect((await readingOf([], 'other_session')).notice).toBe(
      'No internals from IB: market data in use by another session',
    )
  })

  it('has the TICK and the TRIN but no score if its ADD and VOLD were never recorded', async () => {
    const { score, components, trin, note, notice } = await readingOf([
      { time: OPEN + 389 * 60, NYSE: { ...NOTHING, tick: 500, trin: 0.5 }, NASDAQ: NOTHING },
    ])
    expect(score).toBeNull()
    expect(components.map(({ label, text }) => `${label} ${text}`)).toEqual(['TICK +50', 'ADD n/a', 'VOLD n/a'])
    expect([trin, notice]).toEqual(['0.50', 'No score without ADD and VOLD'])
    expect(note).toBeNull()
  })
})
