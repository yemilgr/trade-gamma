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

/** A feed whose requests are answered by hand, in any order, and whose clock goes to so many seconds after the open. */
function feedOf(past = false) {
  let now = OPEN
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
    past,
    () => now,
  )
  const look = (after: number) => {
    now = OPEN + after
    feed.look()
  }
  const scores = () => feed.view()?.session.points.map((point) => point.score && Math.round(point.score))
  return { feed, requests, scores, look }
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

describe('a connection that comes back', () => {
  it('goes on live with each minute once, the missed ones from the new answer', async () => {
    const { feed, requests } = feedOf()
    const at = () => feed.view()?.session.points.map((point) => (point.time - OPEN) / 60)
    feed.load()
    await requests[0].answer(internals([minute(0, 50), minute(1, 20)]))
    feed.receive(heard(minute(1, 30)))
    feed.load()
    feed.receive(heard(minute(4, 60)))
    await requests[1].answer(internals([minute(0, 50), minute(1, 35), minute(2, 10), minute(3, 10), minute(4, 55)]))
    feed.receive(heard(minute(4, 70), true))
    feed.receive(heard(minute(5, 80)))
    expect(at()).toEqual([0, 1, 2, 3, 4, 5])
  })

  it('has the backend gone as its notice until something comes', async () => {
    const { feed, requests } = feedOf()
    feed.load()
    await requests[0].answer(internals([minute(0, 50)]))
    const listener = vi.fn()
    feed.subscribe(listener)
    feed.backendGone()
    expect(feed.view()).toMatchObject({ notice: 'no_backend' })
    expect(listener.mock.calls).toEqual([[null]])
    feed.load()
    await requests[1].answer(internals([minute(0, 50)]))
    expect(feed.view()?.notice).toBeNull()
    feed.backendGone()
    feed.receive(heard(minute(1, 20)))
    expect(feed.view()?.notice).toBeNull()
  })
})

describe('asking again by itself', () => {
  it('does after a first request that fails, saying so meanwhile', async () => {
    const { feed, requests, look } = feedOf()
    const listener = vi.fn()
    feed.subscribe(listener)
    feed.load()
    expect(feed.failed()).toBe(false)
    await requests[0].fail()
    expect([feed.failed(), feed.view()]).toEqual([true, null])
    expect(listener.mock.calls).toEqual([[null]])
    look(14)
    expect(requests).toHaveLength(1)
    look(15)
    look(16)
    expect(requests).toHaveLength(2)
    expect(feed.failed()).toBe(true)
    await requests[1].answer(internals([minute(0, 50)]))
    expect(feed.failed()).toBe(false)
  })

  it('does after one that fails with a session held, which has a gap', async () => {
    const { feed, requests, look } = feedOf()
    feed.load()
    await requests[0].answer(internals([minute(0, 50)]))
    feed.load()
    await requests[1].fail()
    expect(feed.failed()).toBe(false)
    look(15)
    expect(requests).toHaveLength(3)
  })

  it('does in the session once nothing is heard, not while each minute comes', async () => {
    const { feed, requests, look } = feedOf()
    feed.load()
    await requests[0].answer(internals([minute(0, 50)]))
    look(60)
    feed.receive(heard(minute(1, 20), true))
    look(130)
    expect(requests).toHaveLength(1)
    look(135)
    expect(requests).toHaveLength(2)
    // A half day taken for a whole one: it's closed
    await requests[1].answer(internals([minute(0, 50)], { close: OPEN + 120 }))
    look(1000)
    expect(requests).toHaveLength(2)
  })

  it('does out of the session only while there is a notice, so one with its cause gone goes', async () => {
    const { feed, requests, look } = feedOf()
    const night = 12 * 3600
    look(night)
    feed.load()
    await requests[0].answer(internals([minute(0, 50)], { notice: 'disconnected' }))
    look(night + 74)
    expect(requests).toHaveLength(1)
    look(night + 75)
    expect(requests).toHaveLength(2)
    await requests[1].answer(internals([minute(0, 50)]))
    expect(feed.view()?.notice).toBeNull()
    look(night + 1000)
    expect(requests).toHaveLength(2)
  })

  it('does every few minutes while IB refuses some, though minutes come: their history is still missing', async () => {
    const { feed, requests, look } = feedOf()
    look(3600)
    feed.load()
    await requests[0].answer(internals([], { notice: 'other_session' }))
    look(3600 + 179)
    feed.receive(heard(minute(62, 20), false, { notice: 'other_session' }))
    expect(requests).toHaveLength(1)
    look(3600 + 180)
    expect(requests).toHaveLength(2)
    await requests[1].answer(internals([minute(0, 50), minute(62, 20)]))
    feed.receive(heard(minute(63, 20)))
    look(3600 + 185)
    expect(requests).toHaveLength(2)
  })

  it('does every few minutes while a history is missing, in a past session too', async () => {
    for (const past of [false, true]) {
      const { feed, requests, look } = feedOf(past)
      look(3600)
      feed.load()
      await requests[0].answer(internals([minute(0, 50)], { notice: 'history' }))
      look(3600 + 179)
      if (!past) feed.receive(heard(minute(62, 20), false, { notice: 'history' }))
      expect(requests).toHaveLength(1)
      look(3600 + 180)
      expect(requests).toHaveLength(2)
      await requests[1].answer(internals([minute(0, 50)]))
      look(3600 + 240)
      expect(requests).toHaveLength(2)
    }
  })

  it('does soon once the feed was lost for a while, though every minute came', async () => {
    const { feed, requests, look } = feedOf()
    feed.load()
    await requests[0].answer(internals([minute(0, 50)]))
    look(600)
    feed.receive(heard(minute(10, 20), false, { notice: 'history' }))
    look(605)
    expect(requests).toHaveLength(2)
  })

  it('does once, at once, when what kept some from it is gone: another page had it asked for', async () => {
    const { feed, requests, scores } = feedOf()
    feed.load()
    await requests[0].answer(internals([minute(1, 20)], { notice: 'history' }))
    feed.receive(heard(minute(2, 30)))
    feed.receive(heard(minute(2, 40)))
    expect(requests).toHaveLength(2)
    await requests[1].answer(internals([minute(0, 50), minute(1, 20)]))
    feed.receive(heard(minute(2, 45)))
    expect(scores()).toEqual([50, 20, 45])
    expect(requests).toHaveLength(2)
  })

  it('gives the first minute after the open its time', async () => {
    const { feed, requests, look } = feedOf()
    look(-3600)
    feed.load()
    await requests[0].answer(internals([]))
    look(74)
    expect(requests).toHaveLength(1)
    look(75)
    expect(requests).toHaveLength(2)
  })

  it("doesn't while it's stopped, or an answer is waited for", async () => {
    const { feed, requests, look } = feedOf()
    look(1000)
    expect(requests).toHaveLength(0)
    feed.load()
    look(2000)
    expect(requests).toHaveLength(1)
    await requests[0].fail()
    feed.stop()
    look(3000)
    expect([requests.length, feed.failed()]).toEqual([1, false])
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
