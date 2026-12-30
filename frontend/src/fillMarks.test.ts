import { describe, expect, test } from 'vitest'
import { entryPosition, entryPositionId, markText, marksOf, placeMarks, withMark, withOpened, type FillMark } from './fillMarks.ts'
import type { Candle } from './types.ts'

// 2026-11-09 09:30 ET (14:30 UTC), 5-minute candles
const OPEN = Date.UTC(2026, 10, 9, 14, 30) / 1000

function candle(time: number): Candle {
  return { time, open: 1, high: 1, low: 1, close: 1, volume: 1 }
}

const CANDLES = [0, 1, 2, 3].map((n) => candle(OPEN + n * 300))

function mark(overrides: Partial<FillMark> = {}): FillMark {
  return {
    id: '900:756733',
    con_id: 756733,
    symbol: 'SPY',
    sec_type: 'STK',
    expiry: null,
    strike: null,
    right: null,
    action: 'BUY',
    shares: 100,
    price: 598.5,
    time: OPEN + 340,
    ...overrides,
  }
}

describe('withMark', () => {
  test('adds a new order, and replaces one that grew', () => {
    const first = mark()
    const grown = mark({ shares: 150 })
    expect(withMark([], first)).toEqual([first])
    expect(withMark([first, mark({ id: 'b' })], grown).map((m) => m.shares)).toEqual([150, 100])
  })
})

describe('marksOf', () => {
  const option = mark({ id: 'o', con_id: 928, sec_type: 'OPT', symbol: 'SPY' })
  const other = mark({ id: 'q', con_id: 1, symbol: 'QQQ' })

  test("a ticker chart gets the ticker's shares, not its options or another ticker's", () => {
    expect(marksOf([mark(), option, other], { kind: 'ticker', symbol: 'SPY' })).toEqual([mark()])
  })

  test('a contract chart gets only its contract', () => {
    expect(marksOf([mark(), option, other], { kind: 'contract', conId: 928 })).toEqual([option])
  })
})

describe('withOpened', () => {
  test('a mark of a candle born after the chart loaded falls on it, not on the last one loaded', () => {
    const born = [candle(OPEN + 4 * 300), candle(OPEN + 5 * 300)]
    const [placed] = placeMarks([mark({ time: OPEN + 5 * 300 + 7 })], withOpened(CANDLES, born))
    expect(placed.time).toBe(OPEN + 5 * 300)
  })

  test('candles the loaded ones already have are not repeated', () => {
    expect(withOpened(CANDLES, [candle(OPEN + 900)])).toBe(CANDLES)
  })
})

describe('markText', () => {
  test('signs the shares by side', () => {
    expect(markText(mark())).toBe('+100')
    expect(markText(mark({ action: 'SELL', shares: 50 }))).toBe('-50')
    expect(markText(mark({ shares: 0.5 }))).toBe('+0.5')
  })
})

describe('placeMarks', () => {
  test('a mark of an earlier day, whose position is still open, lands on that day among the days drawn', () => {
    const DAY = 24 * 3600
    const days = [0, 1].flatMap((d) => [0, 1, 2, 3].map((n) => candle(OPEN + d * DAY + n * 300)))
    expect(placeMarks([mark(), mark({ id: 'b', time: OPEN + DAY + 10 })], days).map((m) => m.time)).toEqual([
      OPEN + 300,
      OPEN + DAY,
    ])
  })

  test('puts a mark on the candle that holds its instant, at its price', () => {
    expect(placeMarks([mark()], CANDLES)).toEqual([
      { id: '900:756733', time: OPEN + 300, price: 598.5, action: 'BUY', text: '+100', depth: 0 },
    ])
  })

  test('falls on the candle before when its own does not exist', () => {
    const gap = [CANDLES[0], CANDLES[3]]
    expect(placeMarks([mark({ time: OPEN + 700 })], gap).map((m) => m.time)).toEqual([OPEN])
  })

  test('is left out before the first candle, or when the nearest is of another day', () => {
    expect(placeMarks([mark({ time: OPEN - 60 })], CANDLES)).toEqual([])
    const yesterday = [candle(OPEN - 86400)]
    expect(placeMarks([mark()], yesterday)).toEqual([])
  })

  test('is on the last candle when it is past it, the live one not drawn yet', () => {
    expect(placeMarks([mark({ time: OPEN + 5000 })], CANDLES).map((m) => m.time)).toEqual([OPEN + 900])
  })

  test('stacks marks of one side on one candle, and keeps the other side apart', () => {
    const marks = [
      mark({ id: 'a', time: OPEN + 10 }),
      mark({ id: 'b', time: OPEN + 20 }),
      mark({ id: 'c', time: OPEN + 30, action: 'SELL' }),
    ]
    expect(placeMarks(marks, CANDLES).map((m) => [m.id, m.depth])).toEqual([
      ['a', 0],
      ['b', 1],
      ['c', 0],
    ])
  })

  test('nothing without candles', () => {
    expect(placeMarks([mark()], [])).toEqual([])
  })
})

describe('entryPosition', () => {
  const real = CANDLES.map((c, n) => ({ ...c, low: 99, high: 103, close: 100 + n }))
  const opening = (overrides: Partial<FillMark> = {}) =>
    mark({ opens: true, sec_type: 'OPT', right: 'C', price: 1.5, underlying: 101, ...overrides })

  test('shares draw no position, bought or sold', () => {
    const shares = { sec_type: 'STK', right: null, price: 101 }
    expect(entryPosition(opening({ ...shares, time: OPEN + 310 }), real, '5m')).toBeNull()
    expect(entryPosition(opening({ ...shares, action: 'SELL' }), real, '5m')).toBeNull()
  })

  test("an option's position starts at the fill, on the candle it falls in", () => {
    const position = entryPosition(opening({ time: OPEN + 310 }), real, '5m')
    expect(position).toMatchObject({
      kind: 'long', entry: 101, start: OPEN + 310, onCandle: true, id: entryPositionId(opening()),
    })
    expect(position!.stop).toBeLessThan(101)
    expect(position!.target).toBeGreaterThan(101)
  })

  test('its id is a UUID, the same for the same mark and another for another', () => {
    const id = entryPositionId(mark())
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(entryPositionId(mark())).toBe(id)
    expect(entryPositionId(mark({ id: '901:756733' }))).not.toBe(id)
  })

  test('a call is a long and a put a short, at what the underlying traded then', () => {
    const option = { time: OPEN + 310, underlying: 102.37 }
    const call = entryPosition(opening({ ...option, right: 'C' }), real, '5m')
    const put = entryPosition(opening({ ...option, right: 'P' }), real, '5m')
    expect(call).toMatchObject({ kind: 'long', entry: 102.37, start: OPEN + 310 })
    expect(put).toMatchObject({ kind: 'short', entry: 102.37 })
    expect(put!.stop).toBeGreaterThan(102.37)
  })

  test('a fill past the candles loaded keeps its instant and price', () => {
    const later = real.at(-1)!.time + 3 * 300 + 17
    const mark = opening({ sec_type: 'OPT', right: 'C', time: later, underlying: 104 })
    expect(entryPosition(mark, real, '5m')).toMatchObject({ start: later, entry: 104 })
  })

  test("without the underlying's price, the close of the fill's own candle, never an older one's", () => {
    const option = { underlying: null }
    expect(entryPosition(opening({ ...option, time: OPEN + 310 }), real, '5m')).toMatchObject({ entry: 101 })
    expect(entryPosition(opening({ ...option, time: real.at(-1)!.time + 300 }), real, '5m')).toBeNull()
  })

  test('has the stop and the target of the underlying its order had', () => {
    const at = { time: OPEN + 310, underlying: 101 }
    const call = { ...at, underlying_stop: 100.2, underlying_target: 104.5 }
    expect(entryPosition(opening(call), real, '5m')).toMatchObject({ entry: 101, stop: 100.2, target: 104.5 })
    const put = { ...at, right: 'P', underlying_stop: 101.6, underlying_target: 98 }
    expect(entryPosition(opening(put), real, '5m')).toMatchObject({ kind: 'short', stop: 101.6, target: 98 })
  })

  test('with a stop and no target, the target goes twice as far', () => {
    const at = { time: OPEN + 310, underlying: 101, underlying_target: null }
    expect(entryPosition(opening({ ...at, underlying_stop: 100.2 }), real, '5m')).toMatchObject({ stop: 100.2, target: 102.6 })
    expect(entryPosition(opening({ ...at, right: 'P', underlying_stop: 101.6 }), real, '5m')).toMatchObject({ stop: 101.6, target: 99.8 })
    // Filled past its target already
    expect(entryPosition(opening({ ...at, underlying_stop: 100.2, underlying_target: 100.9 }), real, '5m')).toMatchObject({ target: 102.6 })
  })

  test('without a stop of the underlying, or filled past it, is sized as a drawn one', () => {
    const at = { time: OPEN + 310, underlying: 101 }
    const drawn = entryPosition(opening(at), real, '5m')
    expect(entryPosition(opening({ ...at, underlying_stop: null, underlying_target: null }), real, '5m')).toEqual(drawn)
    expect(entryPosition(opening({ ...at, underlying_stop: 101.5, underlying_target: 104 }), real, '5m')).toEqual(drawn)
  })

  test('nothing for an option entered from a drawing, which is on the chart already', () => {
    const drawn = { time: OPEN + 310, drawing_id: '0b8f7a52-6d0e-4c55-9a35-0d6a3c1f2e11' }
    expect(entryPosition(opening({ ...drawn, right: 'C' }), real, '5m')).toBeNull()
    expect(entryPosition(opening({ ...drawn, right: 'P' }), real, '5m')).toBeNull()
    expect(entryPosition(opening({ ...drawn, drawing_id: null }), real, '5m')).not.toBeNull()
  })

  test('nothing for a close, a sold option, no candles or a fill before them', () => {
    expect(entryPosition(mark({ opens: false }), real, '5m')).toBeNull()
    expect(entryPosition(opening({ action: 'SELL' }), real, '5m')).toBeNull()
    expect(entryPosition(opening(), [], '5m')).toBeNull()
    expect(entryPosition(opening({ time: OPEN - 60 }), real, '5m')).toBeNull()
  })
})
