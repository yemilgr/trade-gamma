import { describe, expect, it, vi } from 'vitest'
import { misReading } from './mis.ts'
import { PastInternals } from './pastInternals.ts'
import { ReplayInternals } from './replayInternals.ts'
import type { InternalMinute, Internals, MarketMinute } from './types.ts'

// 2026-12-11, 9:30 to 16:00 ET
const DATE = '2026-12-11'
const OPEN = Date.UTC(2026, 11, 11, 14, 30) / 1000
const CLOSE = OPEN + 390 * 60

const NOTHING: MarketMinute = { tick: null, trin: null, adv: null, dec: null, up_vol: null, down_vol: null }

// A minute whose NYSE score is so much, out of its ADD alone
function minute(after: number, score: number): InternalMinute {
  return { time: OPEN + after * 60, NYSE: { ...NOTHING, adv: 2000 + score * 10, dec: 2000 - score * 10 }, NASDAQ: NOTHING }
}

// From 10 up by one a minute, the whole session
const WHOLE = Array.from({ length: 390 }, (_, after) => minute(after, 10 + (after % 60)))

/** A replay over a session that has these minutes, as it loads. */
function replayOf(minutes: InternalMinute[], more: Partial<Internals> = {}) {
  const fetch = vi.fn(() =>
    Promise.resolve({ session: DATE, open: OPEN, close: CLOSE, minutes, recorded_from: null, notice: null, ...more }),
  )
  const past = new PastInternals(fetch)
  const replay = new ReplayInternals()
  const at = (clock: number) => replay.show(past.of(DATE), clock)
  at(0)
  const heard = vi.fn()
  replay.subscribe(heard)
  return {
    past,
    replay,
    fetch,
    heard,
    load: async () => {
      past.show([DATE], '')
      await new Promise((done) => setTimeout(done))
    },
    // The clock, after so many minutes (and seconds) of the session
    clock: (after: number, seconds = 0) => at(OPEN + after * 60 + seconds),
    minutes: () => replay.view()?.session.points.map(({ time }) => (time - OPEN) / 60),
    // Long after the session: the real clock has nothing to say
    reading: () => misReading(replay.view()!, CLOSE + 86400 * 4),
  }
}

describe('the internals known at an instant of a replay', () => {
  it('are the minutes that had ended by then', async () => {
    const { load, clock, minutes } = replayOf(WHOLE)
    await load()
    clock(3)
    expect(minutes()).toEqual([0, 1, 2])
    // The one in progress is told only whole, which would be the future
    clock(3, 59)
    expect(minutes()).toEqual([0, 1, 2])
    clock(4)
    expect(minutes()).toEqual([0, 1, 2, 3])
    clock(390)
    expect(minutes()).toHaveLength(390)
  })

  it('are nothing until the session loads, and the clock is known', async () => {
    const { past, load, clock, replay, heard } = replayOf(WHOLE)
    clock(3)
    expect(replay.view()).toBeNull()
    await load()
    expect(replay.view()).not.toBeNull()
    expect(heard).toHaveBeenLastCalledWith(null)
    replay.show(past.of(DATE), 0)
    expect(replay.view()).toBeNull()
  })

  it("say so if the session can't be loaded, once the clock is known or not", async () => {
    const { past, load, clock, replay, fetch, heard } = replayOf(WHOLE)
    fetch.mockImplementationOnce(() => Promise.reject(new Error('down')))
    expect(replay.failed()).toBe(false)
    await load()
    expect([replay.failed(), replay.view()]).toEqual([true, null])
    expect(heard.mock.calls).toEqual([[null]])
    clock(3)
    expect(replay.failed()).toBe(true)
    past.show([DATE], 'back')
    await new Promise((done) => setTimeout(done))
    expect([replay.failed(), replay.view()?.session.points.length]).toEqual([false, 3])
  })

  it('go back and forth over the session scored, with nothing scored or asked for again', async () => {
    const { past, load, clock, replay, fetch } = replayOf(WHOLE)
    await load()
    const scored = past.of(DATE).view()!.session.points
    for (const after of [200, 20, 300, 1, 250]) {
      clock(after)
      const points = replay.view()!.session.points
      expect(points).toHaveLength(after)
      expect(points.every((point, i) => point === scored[i])).toBe(true)
    }
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('change only as a minute ends, telling the first one new, or that it all did going back', async () => {
    const { load, clock, replay, heard } = replayOf(WHOLE)
    await load()
    clock(10)
    const view = replay.view()
    heard.mockClear()
    for (const seconds of [15, 30, 45]) clock(10, seconds)
    expect([heard.mock.calls, replay.view() === view]).toEqual([[], true])
    clock(11)
    clock(14, 30)
    clock(5)
    expect(heard.mock.calls).toEqual([[OPEN + 10 * 60], [OPEN + 11 * 60], [null]])
  })

  it('are those of the session replayed now, and none with no replay', async () => {
    const { past, load, clock, replay, minutes, heard } = replayOf(WHOLE)
    await load()
    clock(3)
    heard.mockClear()
    // Not loaded yet
    replay.show(past.of('2026-12-10'), OPEN - 86400 + 600)
    expect(replay.view()).toBeNull()
    clock(5)
    expect(minutes()).toHaveLength(5)
    expect(heard.mock.calls).toEqual([[null], [null]])
    replay.show(null, 0)
    expect(replay.view()).toBeNull()
    past.setMarket('Both')
    expect(replay.view()).toBeNull()
  })

  it('are scored for another market as the session is', async () => {
    const { past, load, clock, heard, reading } = replayOf(WHOLE)
    await load()
    clock(100)
    heard.mockClear()
    past.setMarket('Both')
    expect(reading().market).toBe('NYSE+NASDAQ')
    expect(heard.mock.calls).toEqual([[null]])
  })
})

describe("the replay's reading", () => {
  it('is of the last minute to have ended, whatever the time now', async () => {
    const { load, clock, reading } = replayOf(WHOLE)
    await load()
    const at = (after: number, seconds = 0) => {
      clock(after, seconds)
      const { state, score } = reading()
      return [state, score?.text]
    }
    expect(at(0, 30)).toEqual(['WARM-UP', undefined])
    expect(at(5, 30)).toEqual(['WARM-UP', '+14'])
    expect(at(6)).toEqual(['NEUTRAL', '+15'])
    expect(at(50)).toEqual(['BULL', '+59'])
    // At the end, as a past session
    expect(at(390)).toEqual(['BULL', '+39'])
  })

  it('has no data over a gap, not the last there was', async () => {
    const { load, clock, reading } = replayOf([minute(30, 50), minute(60, 40)])
    await load()
    clock(31)
    expect(reading().state).toBe('BULL')
    clock(40)
    expect(reading()).toMatchObject({ state: 'NO DATA', score: null })
  })

  it("says since when the ADD and VOLD are there once they are, not before", async () => {
    const { load, clock, reading } = replayOf(WHOLE, { recorded_from: OPEN + 72 * 60 })
    await load()
    clock(60)
    expect(reading().note).toBeNull()
    clock(73)
    expect(reading().note).toBe('ADD/VOLD since 10:42')
  })
})
