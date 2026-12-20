import { describe, expect, test } from 'vitest'
import { isPremarket, premarketAllowed, premarketBands, premarketHint, premarketNotice, regularCandles } from './premarket.ts'
import { INTERVALS } from './interval.ts'
import type { Candle } from './types.ts'

// 2026-10-22 and 2026-10-23, 4:00 ET (08:00 UTC) and 9:30 ET (13:30 UTC)
const THU_PRE = Date.UTC(2026, 9, 22, 8, 0) / 1000
const THU_OPEN = Date.UTC(2026, 9, 22, 13, 30) / 1000
const FRI_PRE = Date.UTC(2026, 9, 23, 8, 0) / 1000
const FRI_OPEN = Date.UTC(2026, 9, 23, 13, 30) / 1000
const STEP = 300

function candle(time: number, premarket = false): Candle {
  return { time, open: 1, high: 2, low: 0.5, close: 1.5, volume: 10, ...(premarket && { premarket: true }) }
}

// n 5m candles from a start
function run(start: number, n: number, premarket = false): Candle[] {
  return Array.from({ length: n }, (_, i) => candle(start + i * STEP, premarket))
}

describe('isPremarket', () => {
  test('is the mark the backend puts on the candle, nothing else', () => {
    expect(isPremarket(candle(THU_PRE, true))).toBe(true)
    expect(isPremarket(candle(THU_PRE))).toBe(false)
    expect(isPremarket({ ...candle(THU_OPEN), premarket: false })).toBe(false)
  })
})

describe('regularCandles', () => {
  test('drops the marked ones and keeps the order', () => {
    const regular = run(THU_OPEN, 3)
    expect(regularCandles([...run(THU_PRE, 4, true), ...regular])).toEqual(regular)
  })

  test('is the same list when none is marked', () => {
    const regular = run(THU_OPEN, 3)
    expect(regularCandles(regular)).toBe(regular)
  })

  test('is empty with nothing but premarket', () => {
    expect(regularCandles(run(THU_PRE, 2, true))).toEqual([])
  })
})

describe('premarketBands', () => {
  test('is one band from the first premarket candle to the last', () => {
    const candles = [...run(THU_PRE, 4, true), ...run(THU_OPEN, 3)]
    expect(premarketBands(candles)).toEqual([{ from: THU_PRE, to: THU_PRE + 3 * STEP }])
  })

  test('is one band for each session with premarket', () => {
    const candles = [
      ...run(THU_PRE, 2, true),
      ...run(THU_OPEN, 2),
      ...run(FRI_PRE, 3, true),
      ...run(FRI_OPEN, 2),
    ]
    expect(premarketBands(candles)).toEqual([
      { from: THU_PRE, to: THU_PRE + STEP },
      { from: FRI_PRE, to: FRI_PRE + 2 * STEP },
    ])
  })

  test('skips a session with no premarket', () => {
    const candles = [...run(THU_OPEN, 2), ...run(FRI_PRE, 1, true), ...run(FRI_OPEN, 2)]
    expect(premarketBands(candles)).toEqual([{ from: FRI_PRE, to: FRI_PRE }])
  })

  test('splits a stretch a regular candle interrupts', () => {
    const candles = [candle(THU_PRE, true), candle(THU_PRE + STEP), candle(THU_PRE + 2 * STEP, true)]
    expect(premarketBands(candles)).toEqual([
      { from: THU_PRE, to: THU_PRE },
      { from: THU_PRE + 2 * STEP, to: THU_PRE + 2 * STEP },
    ])
  })

  test('splits premarket candles of two days with no regular candle between', () => {
    const candles = [candle(THU_PRE, true), candle(FRI_PRE, true)]
    expect(premarketBands(candles)).toHaveLength(2)
  })

  test('groups marked candles by the session they carry, not by their date in ET', () => {
    // Thursday 23:50 to Friday 00:05 ET, all of Friday's Globex session (spec 71): one band across midnight
    const thuLate = Date.UTC(2026, 9, 23, 3, 50) / 1000
    const night = run(thuLate, 4, true).map((each) => ({ ...each, session: '2026-10-23' }))
    expect(premarketBands(night)).toEqual([{ from: thuLate, to: thuLate + 3 * STEP }])
    // Thursday 16:55 ET, the end of Thursday's session, then 18:00 ET, the start of Friday's: two bands
    const thuClose = Date.UTC(2026, 9, 22, 20, 55) / 1000
    const thuEvening = Date.UTC(2026, 9, 22, 22, 0) / 1000
    const across = [
      { ...candle(thuClose, true), session: '2026-10-22' },
      { ...candle(thuEvening, true), session: '2026-10-23' },
    ]
    expect(premarketBands(across)).toEqual([
      { from: thuClose, to: thuClose },
      { from: thuEvening, to: thuEvening },
    ])
  })

  test('is empty with no premarket', () => {
    expect(premarketBands(run(THU_OPEN, 3))).toEqual([])
    expect(premarketBands([])).toEqual([])
  })
})

describe('premarketAllowed', () => {
  test('is the intervals that divide the 9:30 open', () => {
    expect(INTERVALS.filter(premarketAllowed)).toEqual(['1m', '2m', '3m', '5m', '10m', '15m', '30m'])
  })

  // The backend's PREMARKET_INTERVALS (spec 30): a change on either side fails here
  test("is the spec's list, and the setting's tooltip says it", () => {
    expect(INTERVALS.filter(premarketAllowed)).toEqual(['1m', '2m', '3m', '5m', '10m', '15m', '30m'])
    expect(premarketHint()).toBe('Intraday intervals of 1, 2, 3, 5, 10, 15 and 30 minutes only')
  })
})

describe('premarketNotice', () => {
  test('says the reason the backend gave', () => {
    expect(premarketNotice('request timed out')).toBe('Pre-market candles unavailable: request timed out')
  })

  test('is none without a reason', () => {
    expect(premarketNotice(null)).toBeNull()
    expect(premarketNotice('')).toBeNull()
  })
})
