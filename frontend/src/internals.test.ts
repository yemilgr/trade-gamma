import { describe, expect, it } from 'vitest'
import { perCandle, scoreSession, stateOf, withMinute, type MisMarket } from './internals.ts'
import type { Interval } from './interval.ts'
import type { InternalMinute, Internals, MarketMinute } from './types.ts'

// A winter session, 9:30 to 16:00 ET
const OPEN = Date.parse('2026-12-15T14:30:00Z') / 1000
const CLOSE = Date.parse('2026-12-15T21:00:00Z') / 1000

const NOTHING: MarketMinute = { tick: null, trin: null, adv: null, dec: null, up_vol: null, down_vol: null }

/** The minute so many after the open, with what each market has in it. */
function minute(after: number, nyse: Partial<MarketMinute>, nasdaq: Partial<MarketMinute> = {}): InternalMinute {
  return { time: OPEN + after * 60, NYSE: { ...NOTHING, ...nyse }, NASDAQ: { ...NOTHING, ...nasdaq } }
}

function internals(minutes: InternalMinute[], bounds: { open?: number; close?: number } = {}): Internals {
  return { session: '2026-12-15', open: OPEN, close: CLOSE, minutes, recorded_from: null, notice: null, ...bounds }
}

/** The components of a session's only minute. */
function components(nyse: Partial<MarketMinute>, nasdaq: Partial<MarketMinute> = {}, market: MisMarket = 'NYSE') {
  return scoreSession(internals([minute(0, nyse, nasdaq)]), market).points[0].components
}

describe('the components', () => {
  it('takes the TICK to ±1 at 1000 on the NYSE and 1500 on NASDAQ, and no further', () => {
    expect(components({ tick: 500 }).tick).toBe(0.5)
    expect(components({ tick: 1000 }).tick).toBe(1)
    expect(components({ tick: -1400 }).tick).toBe(-1)
    expect(components({}, { tick: 750 }, 'NASDAQ').tick).toBe(0.5)
    expect(components({}, { tick: 1500 }, 'NASDAQ').tick).toBe(1)
    expect(components({}, { tick: -2000 }, 'NASDAQ').tick).toBe(-1)
  })

  it('takes the ADD to ±1 at 75/25 stocks, however many there are', () => {
    expect(components({ adv: 2500, dec: 1500 }).add).toBe(0.5)
    expect(components({ adv: 3000, dec: 1000 }).add).toBe(1)
    expect(components({ adv: 750, dec: 250 }).add).toBe(1)
    expect(components({ adv: 100, dec: 3900 }).add).toBe(-1)
  })

  it('takes the VOLD to ±1 at 80/20 volume', () => {
    expect(components({ up_vol: 650e6, down_vol: 350e6 }).vold).toBeCloseTo(0.5)
    expect(components({ up_vol: 800e6, down_vol: 200e6 }).vold).toBeCloseTo(1)
    expect(components({ up_vol: 50e6, down_vol: 950e6 }).vold).toBe(-1)
  })

  it('has none of what is missing or says nothing', () => {
    expect(components({})).toEqual({ tick: null, add: null, vold: null })
    expect(components({ adv: 2000, up_vol: 5e6 })).toMatchObject({ add: null, vold: null })
    expect(components({ adv: 0, dec: 0, up_vol: 0, down_vol: 0 })).toMatchObject({ add: null, vold: null })
  })
})

describe('both markets', () => {
  it('averages each component, capped in its own market first', () => {
    const both = components({ tick: 2000, adv: 2500, dec: 1500 }, { tick: 750, adv: 1000, dec: 3000 }, 'Both')
    expect(both.tick).toBe(0.75)
    expect(both.add).toBe(-0.25)
  })

  it('goes by the one that has a value', () => {
    const both = components({ tick: 500 }, { adv: 1500, dec: 2500 }, 'Both')
    expect(both).toEqual({ tick: 0.5, add: -0.5, vold: null })
  })
})

/** What each minute of a session scores. */
function scores(minutes: InternalMinute[], market: MisMarket = 'NYSE') {
  return scoreSession(internals(minutes), market).points.map((point) => point.score)
}

describe('the score', () => {
  const mixed = { tick: 500, adv: 3000, dec: 1000, up_vol: 100, down_vol: 100 }

  it('is the mean of the three components, from −100 to +100', () => {
    expect(scores([minute(0, mixed)])).toEqual([50])
    expect(scores([minute(0, { tick: 3000, adv: 1, dec: 0, up_vol: 1, down_vol: 0 })])).toEqual([100])
    expect(scores([minute(0, { tick: -3000, adv: 0, dec: 1, up_vol: 0, down_vol: 1 })])).toEqual([-100])
  })

  it("takes no account of the TRIN, which is of how the volume goes with the stocks, not of the market's side", () => {
    expect(scores([minute(0, { ...mixed, trin: 0.2 })])).toEqual([50])
    expect(scores([minute(0, { ...mixed, trin: 5 })])).toEqual([50])
  })

  it("shares out a missing component's weight among the rest", () => {
    expect(scores([minute(0, { tick: 500, adv: 3000, dec: 1000 })])).toEqual([75])
    expect(scores([minute(0, { tick: 500, up_vol: 100, down_vol: 100 })])).toEqual([25])
    expect(scores([minute(0, { adv: 1500, dec: 2500 })])).toEqual([-50])
  })

  it('is none without the ADD and the VOLD: the TICK alone says nothing of the day', () => {
    expect(scores([minute(0, {})])).toEqual([null])
    expect(scores([minute(0, { tick: 900, trin: 0.5 })])).toEqual([null])
    // Of both markets, those of one are enough
    expect(scores([minute(0, { tick: 900 }, { tick: 1350, ...ADD[0] })], 'Both')).toEqual([45])
  })
})

// The ADD alone, for a score of so many: 50, 100, 0 or −100
const ADD = {
  50: { adv: 2500, dec: 1500 },
  100: { adv: 3000, dec: 1000 },
  0: { adv: 2000, dec: 2000 },
  [-50]: { adv: 1500, dec: 2500 },
  [-100]: { adv: 1000, dec: 3000 },
} satisfies Record<number, Partial<MarketMinute>>

describe('a session', () => {
  it("smooths the TICK over 5 minutes, from the session's first", () => {
    const session = scoreSession(
      internals([minute(0, { tick: 300 }), minute(1, { tick: 600 }), minute(2, {}), minute(3, { tick: 1000 })]),
      'NYSE',
    )
    const ticks = session.points.map((point) => point.components.tick)
    expect(ticks[0]).toBe(0.3)
    expect(ticks[1]).toBeCloseTo(0.4)
    // A minute with no TICK has none, not the last one's
    expect(ticks[2]).toBeNull()
    expect(ticks[3]).toBeCloseTo(0.6)
  })

  it('draws the signal as the 9-minute average of the score', () => {
    const { points } = scoreSession(
      internals([minute(0, ADD[50]), minute(1, ADD[100]), minute(2, {}), minute(3, ADD[0])]),
      'NYSE',
    )
    expect(points.map((point) => point.signal)).toEqual([50, 60, null, 48])
  })

  it('starts both again at each open: nothing from before it counts', () => {
    const yesterday = [-1050, -1049].map((after) => minute(after, { tick: -1000, ...ADD[-100] }))
    const before = minute(-1, { tick: -1000, ...ADD[-100] })
    const { points } = scoreSession(internals([...yesterday, before, minute(0, { tick: 600, ...ADD[100] })]), 'NYSE')
    expect(points).toMatchObject([{ time: OPEN, components: { tick: 0.6 }, score: 80, signal: 80 }])
  })

  it('has nothing from its close on, early on a half day', () => {
    const minutes = [209, 210, 389, 390].map((after) => minute(after, ADD[50]))
    const times = (session: Internals) => scoreSession(session, 'NYSE').points.map((point) => (point.time - OPEN) / 60)
    expect(times(internals(minutes))).toEqual([209, 210, 389])
    expect(times(internals(minutes, { close: OPEN + 210 * 60 }))).toEqual([209])
  })
})

describe('a minute heard live', () => {
  const minutes = [
    minute(0, { tick: 300, ...ADD[50] }),
    minute(1, { tick: -600, ...ADD[100] }),
    minute(2, { tick: 900, ...ADD[0] }),
    minute(3, { tick: 100, ...ADD[-50] }),
  ]
  const whole = scoreSession(internals(minutes), 'NYSE')

  it('is added as if it had been loaded with the rest', () => {
    const empty = scoreSession(internals([]), 'NYSE')
    expect(minutes.reduce(withMinute, empty)).toEqual(whole)
  })

  it('in progress, takes the place of what it was', () => {
    const before = scoreSession(internals(minutes.slice(0, 3)), 'NYSE')
    const forming = [-900, 400, 2000].map((tick) => minute(3, { tick }))
    expect([...forming, minutes[3]].reduce(withMinute, before)).toEqual(whole)
  })

  it('leaves the minutes before it alone, not worked out again', () => {
    const added = withMinute(whole, minute(4, { tick: 50 }))
    const changed = withMinute(added, minute(4, { tick: 70 }))
    for (const session of [added, changed]) {
      expect(session.points).toHaveLength(5)
      for (const [index, point] of whole.points.entries()) expect(session.points[index]).toBe(point)
    }
  })

  it('corrects an older one, and those after it', () => {
    const late = scoreSession(internals([minutes[0], minute(1, { tick: 5 }), ...minutes.slice(2)]), 'NYSE')
    expect(withMinute(late, minutes[1])).toEqual(whole)
    const missing = scoreSession(internals([minutes[0], ...minutes.slice(2)]), 'NYSE')
    expect(withMinute(missing, minutes[1])).toEqual(whole)
  })

  it('out of the session changes nothing', () => {
    expect(withMinute(whole, minute(-1, ADD[50]))).toBe(whole)
    expect(withMinute(whole, minute(390, ADD[50]))).toBe(whole)
  })
})

/** A session with a minute of each score (of ADD's), from the open. */
function scored(...each: (keyof typeof ADD | null)[]) {
  return scoreSession(internals(each.map((score, after) => minute(after, score === null ? {} : ADD[score]))), 'NYSE')
}

describe('the points of the candles', () => {
  /** When each candle's point is and the minute it's of, both in minutes after the open. */
  const starts = (interval: Interval, bounds: { open?: number; close?: number } = {}) => {
    const open = bounds.open ?? OPEN
    const minutes = Array.from({ length: 390 }, (_, after) => ({ ...minute(0, ADD[50]), time: open + after * 60 }))
    const session = scoreSession(internals(minutes, bounds), 'NYSE')
    return perCandle(session, interval).map((point) => [(point.time - open) / 60, (point.minute - open) / 60])
  }

  it('are one for each, of its last minute', () => {
    expect(starts('1m')).toHaveLength(390)
    expect(starts('1m').slice(0, 2)).toEqual([[0, 0], [1, 1]])
    expect(starts('5m')).toHaveLength(78)
    expect(starts('5m').slice(0, 2)).toEqual([[0, 4], [5, 9]])
    expect(starts('15m')).toHaveLength(26)
    expect(starts('15m').at(-1)).toEqual([375, 389])
  })

  it("fall where IB's candles start: by the clock, the session's first at its open", () => {
    expect(starts('1h')).toEqual([[0, 29], [30, 89], [90, 149], [150, 209], [210, 269], [270, 329], [330, 389]])
    expect(starts('20m').slice(0, 2)).toEqual([[0, 9], [10, 29]])
    // 9:30, 11:00 and 15:00 in winter; 9:30, 12:00 in summer, an hour of UTC apart
    expect(starts('4h')).toEqual([[0, 89], [90, 329], [330, 389]])
    const summer = { open: Date.parse('2026-07-15T13:30:00Z') / 1000, close: Date.parse('2026-07-15T20:00:00Z') / 1000 }
    expect(starts('4h', summer)).toEqual([[0, 149], [150, 389]])
  })

  it('end with the session, early on a half day', () => {
    expect(starts('1h', { close: OPEN + 210 * 60 }).at(-1)).toEqual([150, 209])
  })

  it('are none on 1d', () => {
    expect(starts('1d')).toEqual([])
  })

  it("carry the minute's score, signal and components", () => {
    const [point] = perCandle(scored(50, 100), '5m')
    expect(point).toMatchObject({ time: OPEN, minute: OPEN + 60, score: 100, signal: 60 })
    expect(point.components).toEqual({ tick: null, add: 1, vold: null })
  })

  it('follow the minute in progress in the last candle', () => {
    let session = scored(50, 50, 50, 50, 50, 50)
    session = withMinute(session, minute(6, ADD[0]))
    expect(perCandle(session, '5m').map((point) => point.score)).toEqual([50, 0])
    session = withMinute(session, minute(6, ADD[100]))
    expect(perCandle(session, '5m').map((point) => point.score)).toEqual([50, 100])
  })

  it('go by the last minute with a score, and have none with no such minute', () => {
    const points = perCandle(scored(50, 100, null, null, null, null), '5m')
    expect(points).toMatchObject([
      { time: OPEN, minute: OPEN + 60, score: 100 },
      { time: OPEN + 300, minute: OPEN + 300, score: null, signal: null, tone: null },
    ])
  })

  it('can be only those from an instant on, the same as among all', () => {
    const session = scored(50, 50, 50, 50, 50, 100, 100, 100, 100, 100, 0)
    const all = perCandle(session, '5m')
    expect(perCandle(session, '5m', OPEN + 600)).toEqual(all.slice(2))
    // An instant inside a candle is that candle's
    expect(perCandle(session, '5m', OPEN + 480)).toEqual(all.slice(1))
    expect(perCandle(session, '5m', OPEN + 900)).toEqual([])
  })
})

describe('the tone', () => {
  /** The tones at 1m from the end of the warm-up on, after a minute of each score. */
  const tones = (...each: (keyof typeof ADD | null)[]) =>
    perCandle(scored(0, 0, 0, 0, ...each), '1m')
      .slice(5)
      .map((point) => point.tone)

  it('says the side of zero and whether it goes on or fades', () => {
    expect(tones(0, 50, 100, 50)).toEqual(['up', 'up', 'fading-up'])
    expect(tones(0, -50, -100, -50)).toEqual(['down', 'down', 'fading-down'])
    expect(tones(100, -50, 0)).toEqual(['down', 'up'])
    expect(tones(50, 50)).toEqual(['up'])
  })

  it('compares with the last score there was', () => {
    expect(tones(100, null, 50)).toEqual([null, 'fading-up'])
  })

  it('is warm in the first 5 minutes', () => {
    expect(perCandle(scored(50, 50, 50, 50, 50, 50), '1m').map((point) => point.tone)).toEqual([
      'warm', 'warm', 'warm', 'warm', 'warm', 'up',
    ])
    // A candle by the minute it shows
    expect(perCandle(scored(50, 50, 50, 50, 50, 50), '15m').map((point) => point.tone)).toEqual(['up'])
    expect(perCandle(scored(50, 50, 50), '15m').map((point) => point.tone)).toEqual(['warm'])
  })

  it('compares candles with the candle before, not the minute before', () => {
    const points = perCandle(scored(100, 100, 100, 100, 100, 0, 0, 0, 0, 50), '5m')
    expect(points.map((point) => point.tone)).toEqual(['warm', 'fading-up'])
  })

  it("goes by the side of zero alone in the session's first candle", () => {
    expect(perCandle(scored(50, 50, 50, 50, 50, 50), '15m')[0].tone).toBe('up')
    expect(perCandle(scored(-50, -50, -50, -50, -50, -50), '15m')[0].tone).toBe('down')
  })
})

describe('the state', () => {
  const bounds = { open: OPEN, close: CLOSE }
  const noon = OPEN + 150 * 60

  it('says which side the market is on, outside the neutral band', () => {
    expect(stateOf(21, noon, bounds)).toBe('BULL')
    expect(stateOf(-64, noon, bounds)).toBe('BEAR')
    for (const score of [20, 0, -20]) expect(stateOf(score, noon, bounds)).toBe('NEUTRAL')
  })

  it('is NO DATA with no score', () => {
    expect(stateOf(null, noon, bounds)).toBe('NO DATA')
  })

  it('is WARM-UP for 5 minutes after the open, whatever the score', () => {
    expect(stateOf(80, OPEN, bounds)).toBe('WARM-UP')
    expect(stateOf(null, OPEN + 299, bounds)).toBe('WARM-UP')
    expect(stateOf(80, OPEN + 300, bounds)).toBe('BULL')
  })

  it('is CLOSED out of the session, early on a half day', () => {
    expect(stateOf(80, OPEN - 1, bounds)).toBe('CLOSED')
    expect(stateOf(80, CLOSE - 1, bounds)).toBe('BULL')
    expect(stateOf(80, CLOSE, bounds)).toBe('CLOSED')
    expect(stateOf(80, OPEN + 210 * 60, { open: OPEN, close: OPEN + 210 * 60 })).toBe('CLOSED')
  })
})
