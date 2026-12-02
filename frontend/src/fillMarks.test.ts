import { describe, expect, test } from 'vitest'
import { entryPosition, entryPositionId, markText, marksOf, placeMarks, withMark, type FillMark } from './fillMarks.ts'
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
  const opening = (overrides: Partial<FillMark> = {}) => mark({ opens: true, price: 101, ...overrides })

  test('shares bought are a long on the candle of the fill, at the price paid', () => {
    const position = entryPosition(opening({ time: OPEN + 310 }), real, 300)
    expect(position).toMatchObject({ kind: 'long', entry: 101, start: OPEN + 300, id: entryPositionId(opening()) })
    expect(position!.stop).toBeLessThan(101)
    expect(position!.target).toBeGreaterThan(101)
  })

  test('a fill in a candle opened since the load starts on its own candle, not the last one loaded', () => {
    const last = real.at(-1)!.time
    expect(entryPosition(opening({ time: last + 3 * 300 + 17 }), real, 300)).toMatchObject({
      start: last + 3 * 300,
    })
    expect(entryPosition(opening({ time: last + 40 }), real, 300)).toMatchObject({ start: last })
  })

  test('the grid steps from the last candle, so hourly candles keep their half hour', () => {
    const half = real.map((c, n) => ({ ...c, time: OPEN + 1800 + n * 3600 }))
    const last = half.at(-1)!.time
    expect(entryPosition(opening({ time: last + 3600 + 5 }), half, 3600)).toMatchObject({ start: last + 3600 })
  })

  test('its id is a UUID, the same for the same mark and another for another', () => {
    const id = entryPositionId(mark())
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(entryPositionId(mark())).toBe(id)
    expect(entryPositionId(mark({ id: '901:756733' }))).not.toBe(id)
  })

  test('shares sold to open are a short', () => {
    const position = entryPosition(opening({ action: 'SELL' }), real, 300)
    expect(position).toMatchObject({ kind: 'short', entry: 101 })
    expect(position!.stop).toBeGreaterThan(101)
  })

  test('a call is a long and a put a short, at the close of the ticker candle', () => {
    const call = entryPosition(opening({ sec_type: 'OPT', right: 'C', price: 1.5, time: OPEN + 310 }), real, 300)
    const put = entryPosition(opening({ sec_type: 'OPT', right: 'P', price: 1.5, time: OPEN + 310 }), real, 300)
    expect(call).toMatchObject({ kind: 'long', entry: 101 })
    expect(put).toMatchObject({ kind: 'short', entry: 101 })
  })

  test('nothing for a close, a sold option, no candles or another day', () => {
    expect(entryPosition(mark({ opens: false }), real, 300)).toBeNull()
    expect(entryPosition(opening({ sec_type: 'OPT', right: 'C', action: 'SELL' }), real, 300)).toBeNull()
    expect(entryPosition(opening(), [], 300)).toBeNull()
    expect(entryPosition(opening({ time: OPEN + 86400 * 2 }), real, 300)).toBeNull()
  })
})
