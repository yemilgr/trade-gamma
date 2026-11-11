import { describe, expect, test } from 'vitest'
import { markText, marksOf, placeMarks, withMark, type FillMark } from './fillMarks.ts'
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
