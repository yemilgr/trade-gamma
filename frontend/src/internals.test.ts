import { describe, expect, test } from 'vitest'
import { indicatorLines } from './indicators.ts'
import {
  NO_INTERNALS,
  problemNotice,
  problemOfError,
  INTERNAL_IDS,
  formatInternal,
  internalNotice,
  laneLevels,
  lanesOf,
  internalsOffered,
  internalsWatchOf,
  laneSegments,
  mergeLive,
  candleStartOf,
  internalStylesOf,
  DEFAULT_INTERNAL_STYLES,
  sessionCount,
  trinSide,
  summaryItems,
  summaryWithInternals,
  tickBand,
  TICK_BANDS,
} from './internals.ts'
import type { Candle } from './types.ts'

// Thursday 22 Oct 2026, 09:30 ET (13:30 UTC), 5-minute candles
const OPEN = Date.UTC(2026, 9, 22, 13, 30) / 1000
const STEP = 300

function candle(time: number): Candle {
  return { time, open: 1, high: 1, low: 1, close: 1, volume: null }
}

// The candles of a session from its first 5-minute slot, n of them
function session(start: number, n: number): Candle[] {
  return Array.from({ length: n }, (_, i) => candle(start + i * STEP))
}

describe('the internals offered', () => {
  test('on any ticker, whatever the case, but never on a contract or with no ticker', () => {
    expect(internalsOffered('SPY', false)).toBe(true)
    expect(internalsOffered('aapl', false)).toBe(true)
    expect(internalsOffered('SPX', false)).toBe(true)
    expect(internalsOffered('SPY', true)).toBe(false)
    expect(internalsOffered(null, false)).toBe(false)
    expect(internalsOffered('', false)).toBe(false)
  })

  test('their notice says why not: only the daily interval', () => {
    expect(internalNotice('AAPL', '5m')).toBeNull()
    expect(internalNotice('SPY', '1d')).toEqual({ text: 'not on 1d', disables: true })
    expect(internalNotice('AAPL', '1d')).toEqual({ text: 'not on 1d', disables: true })
  })

  test('TICK is the first lane, ADD comes after it', () => {
    expect(INTERNAL_IDS[0]).toBe('tick')
    expect(INTERNAL_IDS).toContain('add')
  })
})

describe("a lane's points", () => {
  test('one point per candle, the value of the bar that starts with it', () => {
    const candles = session(OPEN, 3)
    const history = [
      { time: OPEN, value: 100 },
      { time: OPEN + STEP, value: -50 },
      { time: OPEN + 2 * STEP, value: 0 },
    ]

    expect(laneSegments(candles, '5m', history, undefined)).toMatchObject([
      [
        { time: OPEN, value: 100 },
        { time: OPEN + STEP, value: -50 },
        { time: OPEN + 2 * STEP, value: 0 },
      ],
    ])
  })

  test('of samples taken inside a candle, the last of each is its point', () => {
    const candles = session(OPEN, 3)
    const samples = [
      { time: OPEN + 5, value: 10 },
      { time: OPEN + 290, value: 30 },
      { time: OPEN + 20, value: 20 },
      { time: OPEN + 2 * STEP + 5, value: -7 },
    ]

    // The second candle has no sample: a gap, so two stretches
    expect(laneSegments(candles, '5m', samples, undefined)).toMatchObject([
      [{ time: OPEN, value: 30 }],
      [{ time: OPEN + 2 * STEP, value: -7 }],
    ])
  })

  test('a live value inside the last candle is its point, even over a sample', () => {
    const candles = session(OPEN, 1)

    expect(laneSegments(candles, '5m', [{ time: OPEN + 5, value: 1 }], { time: OPEN + 100, value: 9 })).toMatchObject([
      [{ time: OPEN, value: 9 }],
    ])
  })

  test('a candle with no value is a gap, not an interpolated line', () => {
    const candles = session(OPEN, 4)
    const history = [
      { time: OPEN, value: 1 },
      { time: OPEN + STEP, value: 2 },
      { time: OPEN + 3 * STEP, value: 4 },
    ]

    expect(laneSegments(candles, '5m', history, undefined)).toMatchObject([
      [
        { time: OPEN, value: 1 },
        { time: OPEN + STEP, value: 2 },
      ],
      [{ time: OPEN + 3 * STEP, value: 4 }],
    ])
  })

  test('nothing is drawn at the pre-market or after-hours candles', () => {
    // 09:25 ET is before the open; 16:00 ET is after the last candle
    const early = OPEN - STEP
    const late = OPEN + 78 * STEP
    const candles = [candle(early), ...session(OPEN, 2), candle(late)]
    const history = [early, OPEN, OPEN + STEP, late].map((time) => ({ time, value: 7 }))

    const points = laneSegments(candles, '5m', history, undefined).flat()

    expect(points.map((p) => p.time)).toEqual([OPEN, OPEN + STEP])
  })

  test('two sessions are two stretches, whatever lies between them', () => {
    const next = OPEN + 86400
    const candles = [...session(OPEN, 2), ...session(next, 2)]
    const history = candles.map(({ time }) => ({ time, value: 3 }))

    expect(laneSegments(candles, '5m', history, undefined)).toHaveLength(2)
  })

  test("the live value moves the last candle's point", () => {
    const candles = session(OPEN, 2)
    const history = [
      { time: OPEN, value: 10 },
      { time: OPEN + STEP, value: 20 },
    ]
    const live = { time: OPEN + STEP + 42, value: 412 }

    const [points] = laneSegments(candles, '5m', history, live)

    expect(points.map((p) => p.value)).toEqual([10, 412])
  })

  test('the live value makes the point of a live candle history has not reached', () => {
    const candles = session(OPEN, 2)

    expect(laneSegments(candles, '5m', [{ time: OPEN, value: 10 }], { time: OPEN + STEP + 1, value: -3 })).toMatchObject([
      [
        { time: OPEN, value: 10 },
        { time: OPEN + STEP, value: -3 },
      ],
    ])
  })

  test('a live value of another candle than the last moves nothing', () => {
    const candles = session(OPEN, 2)
    const history = [
      { time: OPEN, value: 10 },
      { time: OPEN + STEP, value: 20 },
    ]

    const [points] = laneSegments(candles, '5m', history, { time: OPEN + 5 * STEP, value: 99 })

    expect(points.map((p) => p.value)).toEqual([10, 20])
  })

  test('none with no history and no live value, or with no candles', () => {
    expect(laneSegments(session(OPEN, 2), '5m', undefined, undefined)).toMatchObject([])
    expect(laneSegments([], '5m', [{ time: OPEN, value: 1 }], undefined)).toMatchObject([])
  })

  test('none on the daily interval', () => {
    expect(laneSegments(session(OPEN, 2), '1d', [{ time: OPEN, value: 1 }], undefined)).toMatchObject([])
  })
})

describe('the sessions to ask the history for', () => {
  test('the distinct ET dates of the candles', () => {
    expect(sessionCount([...session(OPEN, 3), ...session(OPEN + 86400, 3)])).toBe(2)
    expect(sessionCount([])).toBe(0)
  })
})

describe('what the socket watches', () => {
  const on = { tick: true } as const

  test('the internals on in the live charts, whatever their ticker', () => {
    expect(
      internalsWatchOf([
        { symbol: 'AAPL', interval: '5m', session: null, on },
        { symbol: 'qqq', interval: '5m', session: null, on },
      ]),
    ).toEqual({ symbol: 'AAPL', ids: ['tick'] })
  })

  test('not a past session, the daily interval or a switch that is off', () => {
    expect(
      internalsWatchOf([
        { symbol: 'SPY', interval: '5m', session: '2026-10-21', on },
        { symbol: 'SPY', interval: '1d', session: null, on },
        { symbol: 'SPY', interval: '5m', session: null, on: { tick: false } },
      ]),
    ).toBeNull()
  })
})

describe('the lanes of the internals pane', () => {
  test('are one per internal that is on, in lane order, whatever the order they were turned on', () => {
    expect(lanesOf({ trin: true })).toEqual(['trin'])
    expect(lanesOf({ trin: true, tick: true })).toEqual(['tick', 'trin'])
    expect(lanesOf({ tick: true, trin: false })).toEqual(['tick'])
  })

  test('are none, so no pane, when none is on', () => {
    expect(lanesOf({})).toEqual([])
    expect(lanesOf({ tick: false, trin: false })).toEqual([])
  })

  test("TRIN's lane has a line at 1 and faint ones at 0.5 and 2; TICK's at 0 and its faint extremes", () => {
    expect(laneLevels('trin')).toEqual([
      { price: 1, faint: false },
      { price: 0.5, faint: true },
      { price: 2, faint: true },
    ])
    expect(laneLevels('tick')).toEqual([
      { price: 600, faint: true },
      { price: 0, faint: false },
      { price: -600, faint: true },
    ])
  })

  test("ADD's lane has a line at 0 and no extremes, its value a whole number", () => {
    expect(laneLevels('add')).toEqual([{ price: 0, faint: false }])
    expect(formatInternal('add', -812.4)).toBe('-812')
    expect(lanesOf({ add: true, tick: true })).toEqual(['tick', 'add'])
  })

  test("TRIN's value is read to two decimals, TICK's as a whole number", () => {
    expect(formatInternal('trin', 0.8249)).toBe('0.82')
    expect(formatInternal('trin', 1)).toBe('1.00')
    expect(formatInternal('tick', 412.4)).toBe('412')
  })

  test('TRIN under 1 is volume backing the buyers, over 1 the sellers, at 1 neither', () => {
    expect(trinSide(0.6)).toBe('buyers')
    expect(trinSide(1.7)).toBe('sellers')
    expect(trinSide(1)).toBe('even')
  })

  test("VOLD's lane has a line at 0 and its value is read in millions, signed", () => {
    expect(laneLevels('vold')).toEqual([{ price: 0, faint: false }])
    expect(formatInternal('vold', 85_400_000)).toBe('+85M')
    expect(formatInternal('vold', -120_000_000)).toBe('-120M')
    expect(formatInternal('vold', 3_400_000)).toBe('+3.4M')
    expect(formatInternal('vold', -1_250_000_000)).toBe('-1,250M')
    expect(formatInternal('vold', 0)).toBe('0')
    expect(formatInternal('vold', 12_000)).toBe('0')
    expect(lanesOf({ vold: true, add: true })).toEqual(['add', 'vold'])
  })

  test('TRIN is the second lane, ADD the third, VOLD the fourth', () => {
    expect(INTERNAL_IDS).toEqual(['tick', 'trin', 'add', 'vold'])
  })
})

describe('tickBand', () => {
  test('0 and up to +600 inclusive is the upper middle band', () => {
    expect(tickBand(0)).toBe('up')
    expect(tickBand(250)).toBe('up')
    expect(tickBand(600)).toBe('up')
  })
  test('past +600 is the high band', () => {
    expect(tickBand(601)).toBe('high')
    expect(tickBand(1200)).toBe('high')
  })
  test('below 0 down to -600 inclusive is the lower middle band', () => {
    expect(tickBand(-0.5)).toBe('down')
    expect(tickBand(-600)).toBe('down')
  })
  test('past -600 is the low band', () => {
    expect(tickBand(-601)).toBe('low')
  })
  test('a missing value has no band', () => {
    expect(tickBand(undefined)).toBeNull()
    expect(tickBand(NaN)).toBeNull()
  })
  test('each band has its own color token', () => {
    const tokens = Object.values(TICK_BANDS).map(({ color }) => color)
    expect(new Set(tokens).size).toBe(4)
    expect(tokens).not.toContain('--indicator-tick')
  })
})

describe('the lanes with no data', () => {
  test('a refused subscription, a silent IB and the rest each have their own notice', () => {
    expect(problemOfError(403, 'IB has no market data subscription for TICK-NYSE: ...')).toBe('permission')
    expect(problemOfError(503, "IB didn't answer the history of TICK-NYSE in 30 s")).toBe('unanswered')
    expect(problemOfError(503, 'IB is disconnected')).toBe('unavailable')
    expect(problemOfError(500, 'boom')).toBe('unavailable')
    expect(problemNotice('permission').text).toBe('no market data permission')
    expect(problemNotice('unanswered').text).toBe('IB did not answer')
    expect(problemNotice('unavailable').text).toBe('IB unavailable')
    expect(problemNotice('permission').disables).toBe(false)
  })

  test("a lane that draws nothing says why: its problem, else 'no data' for IB's silence", () => {
    const candles = session(OPEN, 3)
    const none = indicatorLines(candles, '5m', undefined, undefined, NO_INTERNALS)
    expect(none.tick.notice?.text).toBe('no data')
    expect(none.add.notice?.text).toBe('no data from IB')
    const refused = indicatorLines(candles, '5m', undefined, undefined, {
      ...NO_INTERNALS,
      problems: { tick: 'permission', add: 'unanswered' },
    })
    expect(refused.tick.notice?.text).toBe('no market data permission')
    expect(refused.add.notice?.text).toBe('IB did not answer')
    expect(refused.trin.notice?.text).toBe('no data')
  })

  test('a lane with points shows no notice even if a problem was reported', () => {
    const candles = session(OPEN, 3)
    const lines = indicatorLines(candles, '5m', undefined, undefined, {
      history: { tick: [{ time: OPEN, value: 5 }] },
      live: {},
      problems: { tick: 'permission' },
    })
    expect(lines.tick.notice).toBeNull()
  })

  test('the pre-market and after-hours candles have no points, and a stretch with no history is a gap', () => {
    const pre = OPEN - 3600
    const after = OPEN + 6.5 * 3600
    const candles = [candle(pre), ...session(OPEN, 3), candle(after)]
    const history = [
      { time: pre, value: -2 },
      { time: OPEN, value: 1 },
      { time: OPEN + 2 * STEP, value: 3 },
      { time: after, value: -2 },
    ]
    expect(laneSegments(candles, '5m', history, undefined)).toMatchObject([
      [{ time: OPEN, value: 1 }],
      [{ time: OPEN + 2 * STEP, value: 3 }],
    ])
  })
})

describe('the internals summary', () => {
  // Thursday 22 Oct 2026, 10:00 ET
  const now = Date.UTC(2026, 9, 22, 14, 0) / 1000
  const live = (value: number, time = now - 5) => ({ time, value })

  test('lists only the internals on, in lane order, formatted as the lanes', () => {
    const items = summaryItems(
      { vold: true, tick: true, trin: true, add: true },
      { tick: live(412), trin: live(0.82), add: live(1203), vold: live(85e6) },
      now,
    )
    expect(items.map(({ label, text }) => `${label} ${text}`)).toEqual(['TICK +412', 'TRIN 0.82', 'ADD +1,203', 'VOLD +85M'])
    expect(summaryItems({ trin: true }, { tick: live(5), trin: live(1.3) }, now).map(({ label }) => label)).toEqual(['TRIN'])
    expect(summaryItems({}, { tick: live(5) }, now)).toEqual([])
  })

  test('colors TICK by its band, TRIN by the side it backs, ADD and VOLD by sign', () => {
    const tone = (id: 'tick' | 'trin' | 'add' | 'vold', value: number) =>
      summaryItems({ [id]: true }, { [id]: live(value) }, now)[0].color
    expect(tone('tick', 700)).toBe('--indicator-tick-high')
    expect(tone('tick', 100)).toBe('--indicator-tick-up')
    expect(tone('tick', -100)).toBe('--indicator-tick-down')
    expect(tone('tick', -700)).toBe('--indicator-tick-low')
    expect(tone('trin', 0.8)).toBe('--positive')
    expect(tone('trin', 1.4)).toBe('--negative')
    expect(tone('trin', 1)).toBe('--text-muted')
    expect(tone('add', 10)).toBe('--positive')
    expect(tone('vold', -3e6)).toBe('--negative')
    expect(tone('add', 0)).toBe('--text-muted')
  })

  test('shows a dash for a missing value, one of another day, or outside the regular session', () => {
    const text = (at: number, point?: { time: number; value: number }) =>
      summaryItems({ tick: true }, { tick: point }, at)[0]
    expect(text(now, undefined)).toMatchObject({ text: '—', color: '--text-muted' })
    // Same value read after the close, before the open, and the next day
    const close = Date.UTC(2026, 9, 22, 20, 5) / 1000
    const early = Date.UTC(2026, 9, 22, 13, 0) / 1000
    expect(text(close, live(412, close - 60)).text).toBe('—')
    expect(text(early, live(412, early - 60)).text).toBe('—')
    expect(text(now + 86400, live(412)).text).toBe('—')
    expect(text(now, live(412)).text).toBe('+412')
  })

  test('the menu summary mentions the summary when on', () => {
    expect(summaryWithInternals('VWAP · 20', true)).toBe('VWAP · 20 · Internals summary')
    expect(summaryWithInternals('none', true)).toBe('Internals summary')
    expect(summaryWithInternals('VWAP', false)).toBe('VWAP')
  })
})

describe("a lane's candles", () => {
  test('a history bar with an open, high and low keeps them, its value being the close', () => {
    const [[point]] = laneSegments(session(OPEN, 1), '5m', [{ time: OPEN, value: 120, open: 100, high: 450, low: -200 }], undefined)

    expect(point).toEqual({ time: OPEN, value: 120, open: 100, high: 450, low: -200 })
  })

  test('samples taken inside a candle make its open, high, low and close', () => {
    const samples = [
      { time: OPEN + 5, value: 10 },
      { time: OPEN + 20, value: 50 },
      { time: OPEN + 100, value: -30 },
      { time: OPEN + 290, value: 20 },
    ]

    const [[point]] = laneSegments(session(OPEN, 1), '5m', samples, undefined)

    expect(point).toEqual({ time: OPEN, value: 20, open: 10, high: 50, low: -30 })
  })

  test('a point with no open, high or low is flat at its value', () => {
    const [[point]] = laneSegments(session(OPEN, 1), '5m', [{ time: OPEN, value: 7 }], undefined)

    expect(point).toEqual({ time: OPEN, value: 7, open: 7, high: 7, low: 7 })
  })

  test('the live candle widens the history bar it falls in and closes at the live value', () => {
    const history = [{ time: OPEN, value: 5, open: 4, high: 6, low: 3 }]
    const live = { time: OPEN + 100, value: 9, open: 8, high: 11, low: 2 }

    const [[point]] = laneSegments(session(OPEN, 1), '5m', history, live)

    expect(point).toEqual({ time: OPEN, value: 9, open: 4, high: 11, low: 2 })
  })
})

describe('the live candle built from ticks', () => {
  const tick = (offset: number, value: number) => ({ time: OPEN + offset, value })

  test('the first tick of a candle is its open, high, low and close', () => {
    expect(mergeLive(undefined, tick(5, 10), STEP)).toEqual({ time: OPEN + 5, value: 10, open: 10, high: 10, low: 10 })
  })

  test('later ticks of the candle keep the open and widen the high and low', () => {
    const one = mergeLive(undefined, tick(5, 10), STEP)
    const two = mergeLive(one, tick(60, 25), STEP)
    const three = mergeLive(two, tick(120, -4), STEP)

    expect(three).toEqual({ time: OPEN + 120, value: -4, open: 10, high: 25, low: -4 })
  })

  test('the next candle starts over', () => {
    const before = mergeLive(mergeLive(undefined, tick(5, 10), STEP), tick(60, 25), STEP)

    expect(mergeLive(before, tick(STEP + 1, 3), STEP)).toEqual({ time: OPEN + STEP + 1, value: 3, open: 3, high: 3, low: 3 })
  })

  test('a candle starts on the 09:30 grid of its interval', () => {
    expect(candleStartOf(OPEN + 299, 300)).toBe(OPEN)
    expect(candleStartOf(OPEN + 300, 300)).toBe(OPEN + 300)
    expect(candleStartOf(OPEN + 3599, 3600)).toBe(OPEN)
    expect(candleStartOf(OPEN + 61, 60)).toBe(OPEN + 60)
  })
})

describe("each internal's lane style", () => {
  test('is a line unless it is kept as candles', () => {
    expect(DEFAULT_INTERNAL_STYLES).toEqual({ tick: 'line', trin: 'line', add: 'line', vold: 'line' })
    expect(internalStylesOf({ tick: 'candles', trin: 'bars', add: 3 })).toEqual({
      tick: 'candles',
      trin: 'line',
      add: 'line',
      vold: 'line',
    })
  })

  test('is the default for anything that is not a record', () => {
    expect(internalStylesOf(undefined)).toEqual(DEFAULT_INTERNAL_STYLES)
    expect(internalStylesOf('candles')).toEqual(DEFAULT_INTERNAL_STYLES)
    expect(internalStylesOf(null)).toEqual(DEFAULT_INTERNAL_STYLES)
  })
})
