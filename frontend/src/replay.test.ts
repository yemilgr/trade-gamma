import { describe, expect, it } from 'vitest'
import {
  boundsOf,
  countUpTo,
  fold,
  formingMinute,
  historyBefore,
  moved,
  piecesAt,
  sessionCandles,
  snapshotAt,
} from './replay.ts'
import type { BookSample, Candle, Group } from './types.ts'

// 9:30 ET of Oct 22, 2026
const OPEN = Date.parse('2026-10-22T13:30:00Z') / 1000
const DAY = 24 * 3600

function candle(time: number, open: number, high = open, low = open, close = open, volume: number | null = 100): Candle {
  return { time, open, high, low, close, volume }
}

function group(time: number, price: number, volume = 10, venue: Group['venue'] = 'exchange'): Group {
  return { time, price, volume, venue, side: 'buy', prints: 1 }
}

function sample(time: number, bid: number, ask: number): BookSample {
  return { time, bids: [[bid, 100]], asks: [[ask, 100]] }
}

describe('the session', () => {
  const candles = [
    candle(OPEN - DAY, 1),
    { ...candle(OPEN - 1800, 2), premarket: true },
    candle(OPEN, 3),
    candle(OPEN + DAY, 4),
  ]

  it('has its regular candles apart from what came before it', () => {
    expect(sessionCandles(candles, '2026-10-22').map((c) => c.open)).toEqual([3])
    expect(historyBefore(candles, '2026-10-22').map((c) => c.open)).toEqual([1, 2])
  })

  it('runs from the first minute of any ticker to the close of the last', () => {
    const bounds = boundsOf([[candle(OPEN + 60, 1)], [candle(OPEN, 1), candle(OPEN + 120, 1)], []])
    expect(bounds).toEqual({ start: OPEN, end: OPEN + 180 })
    expect(boundsOf([[]])).toBeNull()
  })

  it('keeps the clock within it', () => {
    const bounds = { start: OPEN, end: OPEN + 600 }
    expect(moved(OPEN, -60, bounds)).toBe(OPEN)
    expect(moved(OPEN, 90, bounds)).toBe(OPEN + 90)
    expect(moved(OPEN + 590, 60, bounds)).toBe(OPEN + 600)
  })
})

describe('what was known at an instant', () => {
  it('counts what is at or before it', () => {
    const times = [10, 20, 20, 30]
    expect([5, 10, 20, 29, 40].map((t) => countUpTo(times, t, (x) => x))).toEqual([0, 1, 3, 3, 4])
  })

  it('has the last snapshot taken by then', () => {
    const snapshots = [{ id: 1, time: OPEN + 60 }, { id: 2, time: OPEN + 135 }]
    expect(snapshotAt(snapshots, OPEN + 59)).toBeNull()
    expect(snapshotAt(snapshots, OPEN + 134)?.id).toBe(1)
    expect(snapshotAt(snapshots, OPEN + 135)?.id).toBe(2)
  })

  it('makes the minute in progress of the trades on an exchange before it', () => {
    const groups = [
      group(OPEN - 1, 90),
      group(OPEN + 1, 100, 5),
      group(OPEN + 2, 500, 7, 'off'),
      group(OPEN + 3, 102, 5),
      group(OPEN + 4, 99, 5),
      group(OPEN + 10, 200),
    ]
    expect(formingMinute(groups, [], OPEN + 10)).toEqual(candle(OPEN, 100, 102, 99, 99, 15))
  })

  it('takes the middle of the book where there were no trades', () => {
    const samples = [sample(OPEN - 2, 50, 51), sample(OPEN + 2, 100, 100.02), sample(OPEN + 30, 101, 101.02)]
    expect(formingMinute([], samples, OPEN + 20)).toEqual(candle(OPEN, 100.01, 100.01, 100.01, 100.01, null))
    expect(formingMinute([], [], OPEN + 20)).toBeNull()
  })

  it('has the minutes closed by then and the one in progress', () => {
    const minutes = [candle(OPEN, 1), candle(OPEN + 60, 2), candle(OPEN + 120, 3)]
    const groups = [group(OPEN + 61, 7)]
    expect(piecesAt(minutes, groups, [], OPEN, OPEN + 180)).toEqual([])
    expect(piecesAt(minutes, groups, [], OPEN + 59, OPEN + 180)).toEqual([])
    expect(piecesAt(minutes, groups, [], OPEN + 90, OPEN + 180).map((c) => c.open)).toEqual([1, 7])
    expect(piecesAt(minutes, groups, [], OPEN + 180, OPEN + 180).map((c) => c.open)).toEqual([1, 2, 3])
  })
})

describe("the candles of a chart's interval", () => {
  const pieces = [
    candle(OPEN, 10, 12, 9, 11, 100),
    candle(OPEN + 60, 11, 15, 11, 14, 50),
    candle(OPEN + 300, 14, 14, 8, 9, null),
  ]

  it('gathers the minutes of each, where IB starts them', () => {
    expect(fold(pieces, [OPEN, OPEN + 300], '5m')).toEqual([
      candle(OPEN, 10, 15, 9, 14, 150),
      candle(OPEN + 300, 14, 14, 8, 9, null),
    ])
    // IB's hours start on the hour: 9:30 is a candle of its own
    const hour = fold([candle(OPEN + 60, 1), candle(OPEN + 1800, 2)], [OPEN, OPEN + 1800], '1h')
    expect(hour.map((c) => c.time)).toEqual([OPEN, OPEN + 1800])
  })

  it('goes on from a short first candle where IB starts the next', () => {
    // Only 9:30's is known: the next 1h one is 10:00's, not 10:30's
    const hour = fold([candle(OPEN + 60, 1), candle(OPEN + 2400, 2), candle(OPEN + 5400, 3)], [OPEN], '1h')
    expect(hour.map((c) => c.time)).toEqual([OPEN, OPEN + 1800, OPEN + 5400])
  })

  it('goes on past the last start it has, and makes a single day of them', () => {
    expect(fold(pieces, [OPEN], '5m').map((c) => c.time)).toEqual([OPEN, OPEN + 300])
    expect(fold(pieces, [OPEN], '1d')).toEqual([candle(OPEN, 10, 15, 8, 9, 150)])
    // Before the first it has, as a daily candle timed after the open
    expect(fold(pieces, [OPEN + 60], '1d').map((c) => c.time)).toEqual([OPEN + 60])
  })

  it('leaves the pieces as they were', () => {
    fold(pieces, [OPEN], '5m')
    expect(pieces[0]).toEqual(candle(OPEN, 10, 12, 9, 11, 100))
  })
})
