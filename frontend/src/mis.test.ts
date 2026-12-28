import { describe, expect, it } from 'vitest'
import { scoreSession } from './internals.ts'
import type { InternalsView } from './internalsFeed.ts'
import {
  clampPanelHeight,
  drawOn,
  loadMisPrefs,
  misReading,
  nextChange,
  panelSession,
  saveMisPrefs,
  sessionMinutes,
} from './mis.ts'
import { stubStorage } from './prefsTestStorage.ts'
import type { InternalMinute, MarketMinute } from './types.ts'

// 2026-12-15, 9:30 to 16:00 ET
const OPEN = Date.UTC(2026, 11, 15, 14, 30) / 1000
const CLOSE = OPEN + 390 * 60
const NOON = OPEN + 150 * 60

const NOTHING: MarketMinute = { tick: null, trin: null, adv: null, dec: null, up_vol: null, down_vol: null }

function minute(after: number, nyse: Partial<MarketMinute>): InternalMinute {
  return { time: OPEN + after * 60, NYSE: { ...NOTHING, ...nyse }, NASDAQ: NOTHING }
}

// What a minute with all of them has: +63
const whole = { tick: 720, adv: 2550, dec: 1450, up_vol: 683, down_vol: 317, trin: 0.717 }

// What a minute scoring so much has, out of its ADD alone
const scoring = (score: number) => ({ adv: 2000 + score * 10, dec: 2000 - score * 10 })

const scored = (...scores: (number | null)[]) =>
  scoreSession(
    { open: OPEN, close: CLOSE, minutes: scores.map((score, after) => minute(after, score === null ? {} : scoring(score))) },
    'NYSE',
  )

function view(minutes: InternalMinute[], more: Partial<InternalsView> = {}): InternalsView {
  const session = scoreSession({ open: OPEN, close: CLOSE, minutes }, 'NYSE')
  return { date: '2026-12-15', session, recordedFrom: null, notice: null, ...more }
}

const FIRST = { market: 'NYSE', components: false, shown: false, open: true, height: 150 } as const

const keptInternals = (value: unknown, charts?: unknown[]) =>
  stubStorage({
    ...(value === undefined ? {} : { 'trade-gamma.internals': JSON.stringify(value) }),
    ...(charts ? { 'trade-gamma.layout': JSON.stringify({ kind: '2-cols', charts }) } : {}),
  })

describe('the kept state', () => {
  it('is off, open and 150 px at first, of the NYSE with no component lines', () => {
    stubStorage({})
    expect(loadMisPrefs()).toEqual(FIRST)
  })

  it('takes the first value for what has no valid one', () => {
    keptInternals({ market: 'LSE', components: 'yes', shown: 1, open: 'no', height: 'tall' })
    expect(loadMisPrefs()).toEqual(FIRST)
    keptInternals(7)
    expect(loadMisPrefs()).toEqual(FIRST)
    keptInternals({ height: 40 })
    expect(loadMisPrefs().height).toBe(90)
  })

  it('is read as it was saved', () => {
    stubStorage({})
    const kept = { market: 'Both', components: true, shown: true, open: false, height: 210 } as const
    saveMisPrefs(kept)
    expect(loadMisPrefs()).toEqual(kept)
  })

  it('is on if a chart had the MIS on, until the panel is kept as on or off', () => {
    keptInternals(undefined, [{ symbol: 'SPY' }, { symbol: 'QQQ', mis: true }])
    expect(loadMisPrefs().shown).toBe(true)
    keptInternals({ market: 'Both' }, [{ symbol: 'SPY', mis: true }])
    expect(loadMisPrefs()).toMatchObject({ market: 'Both', shown: true })
    keptInternals({ shown: false }, [{ symbol: 'SPY', mis: true }])
    expect(loadMisPrefs().shown).toBe(false)
    keptInternals(undefined, [{ symbol: 'SPY', mis: 1 }])
    expect(loadMisPrefs().shown).toBe(false)
  })
})

describe("the panel's height", () => {
  it('is whole pixels, from 90 to a third of the window', () => {
    expect(clampPanelHeight(200.4, 900)).toBe(200)
    expect(clampPanelHeight(10, 900)).toBe(90)
    expect(clampPanelHeight(600, 900)).toBe(300)
  })

  it('is never under 90, however short the window', () => {
    expect(clampPanelHeight(150, 200)).toBe(90)
  })
})

describe('the session the panel shows', () => {
  it("is the one in progress with the active chart live", () => {
    expect(panelSession({ replay: null, chart: null })).toBeNull()
  })

  it("is the active chart's past one, or the replay's over it", () => {
    expect(panelSession({ replay: null, chart: '2026-12-11' })).toBe('2026-12-11')
    expect(panelSession({ replay: '2026-12-09', chart: '2026-12-11' })).toBe('2026-12-09')
  })
})

describe("the panel's time axis", () => {
  it('has every minute of a whole session, from its open up to its close', () => {
    const minutes = sessionMinutes(OPEN, CLOSE)
    expect(minutes).toHaveLength(390)
    expect(minutes[0]).toEqual({ time: OPEN })
    expect(minutes.at(-1)).toEqual({ time: CLOSE - 60 })
  })

  it('ends at 13:00 on a half day', () => {
    expect(sessionMinutes(OPEN, OPEN + 210 * 60)).toHaveLength(210)
  })
})

describe('the reading', () => {
  it('has the state, the score and each component, over 100', () => {
    const reading = misReading(view([minute(150, whole)]), NOON)
    expect(reading).toEqual({
      market: 'NYSE',
      state: 'BULL',
      tone: 'positive',
      score: { text: '+63', tone: 'positive' },
      components: [
        { id: 'tick', label: 'TICK', text: '+72', tone: 'positive' },
        { id: 'add', label: 'ADD', text: '+55', tone: 'positive' },
        { id: 'vold', label: 'VOLD', text: '+61', tone: 'positive' },
      ],
      trin: '0.72',
      note: null,
      notice: null,
    })
  })

  it('tells a negative number by its sign, and rounds to a zero with none', () => {
    const { state, tone, score, components, trin } = misReading(
      view([minute(150, { tick: -900, adv: 1999, dec: 2001, trin: 2 })]),
      NOON,
    )
    expect([state, tone, score]).toEqual(['BEAR', 'negative', { text: '−45', tone: 'negative' }])
    expect(components.map(({ text, tone }) => [text, tone])).toEqual([
      ['−90', 'negative'],
      ['0', 'flat'],
      ['n/a', 'none'],
    ])
    expect(trin).toBe('2.00')
  })

  it('is of both markets', () => {
    const { date, recordedFrom, notice, session } = view([minute(150, whole)])
    const both = scoreSession({ ...session, minutes: [minute(150, whole)] }, 'Both')
    const reading = misReading({ date, recordedFrom, notice, session: both }, NOON)
    expect([reading.market, reading.trin]).toEqual(['NYSE+NASDAQ', '0.72 / n/a'])
  })

  it('is neither way in the neutral band nor warming up', () => {
    expect(misReading(view([minute(150, scoring(12))]), NOON)).toMatchObject({ state: 'NEUTRAL', tone: 'flat' })
    expect(misReading(view([minute(1, scoring(80))]), OPEN + 90)).toMatchObject({
      state: 'WARM-UP',
      tone: 'flat',
      score: { text: '+80', tone: 'positive' },
    })
  })

  it('has no score, and every component n/a, with no data in the session', () => {
    const { state, score, components } = misReading(view([minute(149, scoring(40)), minute(150, {})]), NOON)
    expect([state, score]).toEqual(['NO DATA', null])
    expect(components.map(({ text }) => text)).toEqual(['n/a', 'n/a', 'n/a'])
  })

  it('once closed has the last score there was, and before the open only says so', () => {
    const closed = misReading(view([minute(388, scoring(40)), minute(389, {})]), CLOSE)
    expect(closed).toMatchObject({ state: 'CLOSED', tone: 'flat', score: { text: '+40' } })
    expect(closed.components).toHaveLength(3)
    expect(misReading(view([]), OPEN - 60)).toMatchObject({ state: 'CLOSED', score: null, components: [], trin: null, note: null })
  })

  it('has no score without the ADD and the VOLD, but what there is of the rest', () => {
    const lacking = view([minute(150, { tick: -50, trin: 0.78 })])
    for (const [now, state] of [[NOON, 'NO DATA'], [CLOSE, 'CLOSED']] as const) {
      const { components, ...reading } = misReading(lacking, now)
      expect(reading).toMatchObject({ state, tone: 'flat', score: null, trin: '0.78' })
      expect(reading.notice).toBe('No score without ADD and VOLD')
      expect(components.map(({ text }) => text)).toEqual(['−5', 'n/a', 'n/a'])
    }
  })

  it('says since when the ADD and VOLD are there, if not since the open', () => {
    const note = (recordedFrom: number | null) => misReading(view([minute(150, whole)], { recordedFrom }), NOON).note
    expect(note(OPEN + 72 * 60)).toBe('ADD/VOLD since 10:42')
    expect(note(OPEN)).toBeNull()
    expect(note(null)).toBeNull()
  })
})

describe('the reading of a session that is not followed live', () => {
  // Years after it
  const later = CLOSE + 900 * 86400

  it('is of the minute it stands at, whatever the time now', () => {
    const session = [minute(2, scoring(80)), minute(150, scoring(40)), minute(151, scoring(-70))]
    const reading = (at: number) => misReading(view(session, { at: OPEN + at * 60 }), later)
    expect(reading(151)).toMatchObject({ state: 'BEAR', tone: 'negative', score: { text: '−70' } })
    expect(reading(150)).toMatchObject({ state: 'BULL', score: { text: '+40' } })
    expect(reading(2)).toMatchObject({ state: 'WARM-UP', score: { text: '+80' } })
  })

  it('has no data in a minute that has none, not what the one before had', () => {
    const { state, score, components } = misReading(view([minute(150, scoring(40))], { at: OPEN + 155 * 60 }), later)
    expect([state, score, components.map(({ text }) => text)]).toEqual(['NO DATA', null, ['n/a', 'n/a', 'n/a']])
  })
})

describe('data that stops', () => {
  const stopped = view([minute(149, whole), minute(150, whole)])

  it('is no data once the minute after the last one has gone by, not its last value', () => {
    expect(misReading(stopped, NOON + 119)).toMatchObject({ state: 'BULL', notice: null })
    const reading = misReading(stopped, NOON + 120)
    expect(reading).toMatchObject({ state: 'NO DATA', score: null, notice: 'No internals from IB' })
    expect(reading.components.map(({ text }) => text)).toEqual(['n/a', 'n/a', 'n/a'])
  })

  it('is the last score once closed, as on any day', () => {
    expect(misReading(stopped, CLOSE)).toMatchObject({ state: 'CLOSED', score: { text: '+63' } })
  })
})

describe('the notice', () => {
  const notice = (more: Partial<InternalsView>, minutes: InternalMinute[], now = NOON) =>
    misReading(view(minutes, more), now).notice

  it('says why there are none in the session', () => {
    expect(notice({ notice: 'subscription' }, [])).toBe('No internals from IB: market data subscription')
    expect(notice({ notice: 'other_session' }, [])).toBe('No internals from IB: market data in use by another session')
    expect(notice({ notice: 'disconnected' }, [])).toBe('No internals from IB: TWS or Gateway disconnected')
    expect(notice({ notice: 'history' }, [])).toBe("No internals from IB: trying IB's history again")
    expect(notice({ notice: 'no_backend' }, [])).toBe('No internals: the backend is down')
    expect(notice({}, [])).toBe('No internals from IB')
  })

  it("is there at once with nothing connected, the last score no longer the market's", () => {
    for (const cause of ['disconnected', 'no_backend'] as const) {
      const reading = misReading(view([minute(150, whole)], { notice: cause }), NOON)
      expect(reading).toMatchObject({ state: 'NO DATA', score: null })
      expect(reading.notice).not.toBeNull()
    }
  })

  it("says only some are missing if there's a score, and nothing if the market shown has them all", () => {
    expect(notice({ notice: 'subscription' }, [minute(150, scoring(40))])).toBe(
      'Some internals missing: market data subscription',
    )
    expect(notice({ notice: 'subscription' }, [minute(150, whole)])).toBeNull()
    // The NASDAQ's are missing
    const both = scoreSession({ open: OPEN, close: CLOSE, minutes: [minute(150, whole)] }, 'Both')
    expect(notice({ session: both, notice: 'subscription' }, [])).toBe(
      'Some internals missing: market data subscription',
    )
  })

  it('names what IB sends nothing of while the TICK comes', () => {
    const tick = [minute(150, { tick: 720 })]
    expect(notice({ notice: 'silent' }, tick)).toBe('No score: IB is not sending TRIN, ADD or VOLD')
    const scoring = [minute(150, { ...whole, trin: null })]
    expect(notice({ notice: 'silent' }, scoring)).toBe('Some internals missing: IB is not sending TRIN')
    // What isn't sent may be of the other market
    expect(notice({ notice: 'silent' }, [minute(150, whole)])).toBeNull()
  })

  it('says a history is missing however whole the last minute is: it lacks those before', () => {
    const missing = "Some internals missing: trying IB's history again"
    expect(notice({ notice: 'history' }, [minute(150, whole)])).toBe(missing)
    expect(notice({ notice: 'history' }, [minute(0, whole), minute(389, whole)], CLOSE)).toBe(missing)
  })

  it('says there is no score without the ADD and the VOLD, and why if IB refuses them', () => {
    const lacking = [minute(150, { tick: 100, trin: 1 })]
    expect(notice({}, lacking)).toBe('No score without ADD and VOLD')
    expect(notice({ notice: 'subscription' }, lacking)).toBe('No score without ADD and VOLD: market data subscription')
    // IB has no history of them to try again
    expect(notice({ notice: 'history' }, lacking)).toBe('No score without ADD and VOLD')
    // Nor gives those of a past session, whatever it refuses now
    expect(notice({ notice: 'subscription', at: NOON }, lacking)).toBe('No score without ADD and VOLD')
    // They take a moment to come after the open
    expect(notice({}, [minute(0, { tick: 100 })], OPEN + 30)).toBeNull()
  })

  it('is there as soon as a minute comes with nothing in it', () => {
    expect(notice({}, [minute(149, whole), minute(150, {})])).toBe('No internals from IB')
  })

  it('waits for the first minute after the open', () => {
    expect(notice({}, [minute(0, {})], OPEN + 30)).toBeNull()
    expect(notice({}, [], OPEN + 59)).toBeNull()
    expect(notice({}, [], OPEN + 60)).toBe('No internals from IB')
    expect(notice({ notice: 'disconnected' }, [], OPEN + 1)).toBe('No internals from IB: TWS or Gateway disconnected')
  })

  it('is that the market is closed before the open, unless something is wrong already', () => {
    expect(notice({}, [], OPEN - 60)).toBe('Market closed')
    expect(notice({ notice: 'no_backend' }, [], OPEN - 60)).toBe('No internals: the backend is down')
  })

  it('is none once closed with the whole day, and why if part of it is missing', () => {
    const day = [minute(0, whole), minute(389, whole)]
    expect(notice({}, day, CLOSE)).toBeNull()
    expect(notice({ notice: 'no_backend' }, day, CLOSE)).toBeNull()
    expect(notice({ notice: 'disconnected' }, day, CLOSE)).toBe('Some internals missing: TWS or Gateway disconnected')
    expect(notice({ notice: 'subscription' }, day, CLOSE)).toBeNull()
    expect(notice({}, [], CLOSE)).toBe('No internals from IB')
  })
})

describe('the next change of the state by the clock alone', () => {
  it('is the open, its first minute, the end of the warm-up, then the close', () => {
    const { session } = view([])
    expect(nextChange(session, OPEN - 10)).toBe(OPEN)
    expect(nextChange(session, OPEN)).toBe(OPEN + 60)
    expect(nextChange(session, OPEN + 60)).toBe(OPEN + 300)
    expect(nextChange(session, NOON)).toBe(CLOSE)
    expect(nextChange(session, CLOSE)).toBeNull()
  })

  it('is when the last minute gets old, if nothing else is heard', () => {
    const { session } = view([minute(150, whole)])
    expect(nextChange(session, NOON + 5)).toBe(NOON + 120)
    expect(nextChange(session, NOON + 120)).toBe(CLOSE)
  })
})

describe('what to draw', () => {
  const candles = (...afters: number[]) => afters.map((after) => ({ time: OPEN + after * 60 }))
  const afters = (points: { time: number }[]) => points.map((point) => (point.time - OPEN) / 60)

  it('is every candle at first, or when the whole session changed', () => {
    const whole = drawOn(scored(10, 20, 30), '1m', candles(-5, 0, 1, 2), { drawn: null, from: OPEN + 120 })
    expect(whole.anew).toBe(true)
    expect(afters(whole.points)).toEqual([0, 1, 2])
    expect(drawOn(scored(10, 20, 30), '1m', candles(0, 1, 2), { drawn: OPEN + 120, from: null }).anew).toBe(true)
  })

  it('is the last candle after a minute, and the new one with it', () => {
    const same = drawOn(scored(10, 20, 30), '1m', candles(0, 1, 2), { drawn: OPEN + 120, from: OPEN + 120 })
    expect([same.anew, afters(same.points)]).toEqual([false, [2]])
    const next = drawOn(scored(10, 20, 30), '1m', candles(0, 1, 2), { drawn: OPEN + 60, from: OPEN + 120 })
    expect([next.anew, afters(next.points)]).toEqual([false, [1, 2]])
  })

  it("holds a point whose candle the chart doesn't have yet, until it does", () => {
    const early = drawOn(scored(10, 20, 30), '1m', candles(0, 1), { drawn: OPEN + 60, from: OPEN + 120 })
    expect(afters(early.points)).toEqual([1])
    const then = drawOn(scored(10, 20, 30, 40), '1m', candles(0, 1, 2, 3), { drawn: OPEN + 60, from: OPEN + 180 })
    expect([then.anew, afters(then.points)]).toEqual([false, [1, 2, 3]])
  })

  it('is every candle after a minute older than the last one drawn', () => {
    const late = drawOn(scored(10, 20, 30), '1m', candles(0, 1, 2), { drawn: OPEN + 120, from: OPEN + 60 })
    expect([late.anew, afters(late.points)]).toEqual([true, [0, 1, 2]])
    // Not one inside the candle drawn
    const inside = drawOn(scored(10, 20, 30), '5m', candles(0), { drawn: OPEN, from: OPEN + 60 })
    expect([inside.anew, afters(inside.points)]).toEqual([false, [0]])
  })

  it('is nothing on candles of another day', () => {
    expect(drawOn(scored(10, 20), '1m', candles(-1440, -1439), { drawn: null, from: null }).points).toEqual([])
  })
})
