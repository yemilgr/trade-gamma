import { describe, expect, it, vi } from 'vitest'
import { InternalsFeed } from './internalsFeed.ts'
import type { InternalMinute, Internals, InternalsMessage, MarketMinute } from './types.ts'

// 2026-12-15, 9:30 to 16:00 ET
const OPEN = Date.UTC(2026, 11, 15, 14, 30) / 1000
const CLOSE = OPEN + 390 * 60
const DAY = 24 * 3600

const NOTHING: MarketMinute = { tick: null, trin: null, adv: null, dec: null, up_vol: null, down_vol: null }

// A minute whose NYSE score is so much, out of its ADD alone, and whose NASDAQ's is the opposite
function minute(after: number, score: number, open = OPEN): InternalMinute {
  const add = (of: number) => ({ ...NOTHING, adv: 2000 + of * 10, dec: 2000 - of * 10 })
  return { time: open + after * 60, NYSE: add(score), NASDAQ: add(-score) }
}

function internals(minutes: InternalMinute[], more: Partial<Internals> = {}): Internals {
  return { session: '2026-12-15', open: OPEN, close: CLOSE, minutes, recorded_from: null, notice: null, ...more }
}

function heard(of: InternalMinute, closed = false, more: Partial<InternalsMessage> = {}): InternalsMessage {
  return { type: 'internals', minute: of, closed, recorded_from: null, notice: null, ...more }
}

/** A feed whose requests are answered by hand, in any order. */
function feedOf() {
  const requests: { answer: (internals: Internals) => Promise<void>; fail: () => Promise<void> }[] = []
  const feed = new InternalsFeed(
    () =>
      new Promise((resolve, reject) => {
        const settled = () => new Promise<void>((done) => setTimeout(done))
        requests.push({
          answer: (internals) => (resolve(internals), settled()),
          fail: () => (reject(new Error('down')), settled()),
        })
      }),
  )
  const scores = () => feed.view()?.session.points.map((point) => point.score && Math.round(point.score))
  return { feed, requests, scores }
}

describe('a session', () => {
  it('is scored once it loads, and the minutes heard then go on from it', async () => {
    const { feed, requests, scores } = feedOf()
    feed.load()
    expect(feed.view()).toBeNull()
    await requests[0].answer(internals([minute(0, 50), minute(1, 20)], { recorded_from: OPEN + 60 }))
    expect(feed.view()).toMatchObject({ date: '2026-12-15', recordedFrom: OPEN + 60, notice: null })
    expect(scores()).toEqual([50, 20])

    feed.receive(heard(minute(1, 30)))
    feed.receive(heard(minute(1, 40), true))
    feed.receive(heard(minute(2, 60)))
    expect(scores()).toEqual([50, 40, 60])
    expect(requests).toHaveLength(1)
  })

  it('has what was heard while it loaded', async () => {
    const { feed, requests, scores } = feedOf()
    feed.load()
    feed.receive(heard(minute(1, 30), true))
    feed.receive(heard(minute(2, 60)))
    await requests[0].answer(internals([minute(0, 50), minute(1, 20)]))
    expect(scores()).toEqual([50, 30, 60])
  })

  it('is not taken back by a minute heard in progress that had ended by its answer', async () => {
    const { feed, requests, scores } = feedOf()
    feed.load()
    feed.receive(heard(minute(0, 10)))
    await requests[0].answer(internals([minute(0, 50), minute(1, 20)]))
    expect(scores()).toEqual([50, 20])
  })
})

describe('who listens', () => {
  it('hears from what minute it changed, or that it all did', async () => {
    const { feed, requests } = feedOf()
    const listener = vi.fn()
    const stop = feed.subscribe(listener)
    feed.load()
    await requests[0].answer(internals([minute(0, 50)]))
    expect(listener.mock.calls).toEqual([[null]])
    feed.receive(heard(minute(1, 20)))
    expect(listener).toHaveBeenLastCalledWith(OPEN + 60)
    stop()
    feed.receive(heard(minute(1, 30)))
    expect(listener).toHaveBeenCalledTimes(2)
  })

  it('reads the same view until it changes', async () => {
    const { feed, requests } = feedOf()
    feed.load()
    await requests[0].answer(internals([minute(0, 50)]))
    const before = feed.view()
    expect(feed.view()).toBe(before)
    feed.receive(heard(minute(0, 50)))
    expect(feed.view()).not.toBe(before)
  })
})

describe('the market', () => {
  it('scores the session held again, with no request', async () => {
    const { feed, requests, scores } = feedOf()
    feed.load()
    await requests[0].answer(internals([minute(0, 50)]))
    const listener = vi.fn()
    feed.subscribe(listener)
    feed.setMarket('NASDAQ')
    expect(scores()).toEqual([-50])
    expect(listener.mock.calls).toEqual([[null]])
    feed.setMarket('NASDAQ')
    expect(listener).toHaveBeenCalledTimes(1)
    feed.receive(heard(minute(1, 20)))
    expect(scores()).toEqual([-50, -20])
    expect(requests).toHaveLength(1)
  })

  it('is the one chosen before it loaded', async () => {
    const { feed, requests, scores } = feedOf()
    feed.setMarket('NASDAQ')
    feed.load()
    await requests[0].answer(internals([minute(0, 50)]))
    expect(scores()).toEqual([-50])
  })
})

describe('loading again', () => {
  it('fills the gap, what was there staying until it answers', async () => {
    const { feed, requests, scores } = feedOf()
    feed.load()
    await requests[0].answer(internals([minute(0, 50)]))
    feed.load()
    expect(scores()).toEqual([50])
    feed.receive(heard(minute(3, 80)))
    await requests[1].answer(internals([minute(0, 50), minute(1, 10), minute(2, 20)]))
    expect(scores()).toEqual([50, 10, 20, 80])
  })

  it('goes by the last request, whatever the order of the answers', async () => {
    const { feed, requests, scores } = feedOf()
    feed.load()
    feed.load()
    await requests[1].answer(internals([minute(0, 20)]))
    await requests[0].answer(internals([minute(0, 90)]))
    expect(scores()).toEqual([20])
  })

  it('keeps what it had if it fails', async () => {
    const { feed, requests, scores } = feedOf()
    feed.load()
    await requests[0].answer(internals([minute(0, 50)]))
    feed.load()
    await requests[1].fail()
    expect(scores()).toEqual([50])
  })
})

describe("a minute that isn't the session's", () => {
  it('asks for its session once: a page left open until the next day', async () => {
    const { feed, requests, scores } = feedOf()
    feed.load()
    await requests[0].answer(internals([minute(0, 50)]))
    const open = OPEN + DAY
    feed.receive(heard(minute(0, 10, open)))
    feed.receive(heard(minute(0, 15, open)))
    expect(requests).toHaveLength(2)
    await requests[1].answer(internals([], { session: '2026-12-16', open, close: open + 390 * 60 }))
    expect(feed.view()?.date).toBe('2026-12-16')
    expect(scores()).toEqual([15])
  })

  it('asks no more than once a minute while the answer is of another, or none comes', async () => {
    const { feed, requests } = feedOf()
    feed.load()
    await requests[0].fail()
    feed.receive(heard(minute(5, 10)))
    expect(requests).toHaveLength(2)
    await requests[1].fail()
    feed.receive(heard(minute(5, 20)))
    expect(requests).toHaveLength(2)
    feed.receive(heard(minute(6, 20)))
    expect(requests).toHaveLength(3)
  })
})

describe('stopped', () => {
  it('lets go of everything: neither an answer nor a late message brings it back', async () => {
    const { feed, requests } = feedOf()
    feed.load()
    await requests[0].answer(internals([minute(0, 50)]))
    feed.load()
    feed.stop()
    expect(feed.view()).toBeNull()
    await requests[1].answer(internals([minute(0, 50)]))
    feed.receive(heard(minute(1, 20)))
    expect(feed.view()).toBeNull()
    expect(requests).toHaveLength(2)
  })
})
