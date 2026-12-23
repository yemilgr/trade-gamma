import { describe, expect, test } from 'vitest'
import { futureOpenRefusal, futureClosed, isContinuous, monthName, priceDecimals, rollNotice, rootOf } from './futures.ts'
import { isPremarket, premarketBands, regularCandles } from './premarket.ts'
import type { Candle } from './types.ts'

describe('isContinuous', () => {
  test('is a ticker that ends in 1!, with a root before it', () => {
    expect(isContinuous('MNQ1!')).toBe(true)
    expect(isContinuous('es1!')).toBe(true)
    expect(isContinuous('ES')).toBe(false)
    expect(isContinuous('1!')).toBe(false)
    expect(isContinuous('')).toBe(false)
  })

  test('has the root before the suffix', () => {
    expect(rootOf('mnq1!')).toBe('MNQ')
  })
})

describe('priceDecimals', () => {
  test('is the fewest decimals that write the tick exactly', () => {
    expect(priceDecimals(0.25)).toBe(2)
    expect(priceDecimals(0.1)).toBe(1)
    expect(priceDecimals(1)).toBe(0)
    expect(priceDecimals(0.01)).toBe(2)
    expect(priceDecimals(0.0001)).toBe(4)
  })

  test('writes a 1/64 tick in decimals, at most 6', () => {
    expect(priceDecimals(1 / 64)).toBe(6)
    expect(priceDecimals(1 / 3)).toBe(6)
  })
})

// Candles of 30 minutes from Sunday 20 Dec 2026 18:00 ET (23:00 UTC), session Monday the 21st
const SUNDAY_EVENING = Date.UTC(2026, 11, 20, 23, 0) / 1000
const HALF = 1800

function candle(time: number, session: string, overnight = false): Candle {
  return { time, open: 1, high: 2, low: 0.5, close: 1.5, volume: 1, session, ...(overnight && { overnight: true }) }
}

// The 30-minute candles from one time to another, by the session and mark each gets
function run(from: number, count: number, session: string, overnight: boolean): Candle[] {
  return Array.from({ length: count }, (_, i) => candle(from + i * HALF, session, overnight))
}

describe("the overnight of a future's session", () => {
  // 18:00 to 9:30 is 31 candles; 9:30 to 16:00 is 13; 16:00 to 17:00 is 2
  const night = run(SUNDAY_EVENING, 31, '2026-12-21', true)
  const regular = run(SUNDAY_EVENING + 31 * HALF, 13, '2026-12-21', false)
  const evening = run(SUNDAY_EVENING + 44 * HALF, 2, '2026-12-21', true)

  test('is premarket for every layer that draws or treats one', () => {
    expect(isPremarket(night[0])).toBe(true)
    expect(isPremarket(regular[0])).toBe(false)
    expect(regularCandles([...night, ...regular, ...evening])).toEqual(regular)
  })

  test('has a band that crosses midnight, and two stretches in a session', () => {
    const bands = premarketBands([...night, ...regular, ...evening])
    expect(bands).toEqual([
      { from: night[0].time, to: night.at(-1)!.time },
      { from: evening[0].time, to: evening.at(-1)!.time },
    ])
    // The night spans midnight ET (05:00 UTC)
    expect(bands[0].to - bands[0].from).toBeGreaterThan(9 * 3600)
  })

  test("doesn't join the evening of one session to the night of the next", () => {
    const next = run(Date.UTC(2026, 11, 21, 23, 0) / 1000, 2, '2026-12-22', true)
    const bands = premarketBands([...night, ...regular, ...evening, ...next])
    expect(bands).toHaveLength(3)
  })
})

describe('futureClosed', () => {
  // Monday 21 Dec 2026 session: 18:00 ET Sunday to 17:00 ET Monday; Tuesday's from 18:00 Monday
  const sessions = [
    { start: Date.UTC(2026, 11, 20, 23, 0) / 1000, end: Date.UTC(2026, 11, 21, 22, 0) / 1000 },
    { start: Date.UTC(2026, 11, 21, 23, 0) / 1000, end: Date.UTC(2026, 11, 22, 22, 0) / 1000 },
  ]

  test('is open inside a session', () => {
    expect(futureClosed(sessions, Date.UTC(2026, 11, 21, 15, 0) / 1000)).toBeNull()
  })

  test('says when it opens between two sessions', () => {
    expect(futureClosed(sessions, Date.UTC(2026, 11, 21, 22, 30) / 1000)).toBe('Closed until Dec 21, 18:00 ET')
  })

  test('says it is closed when no session of IB is left, or none is known', () => {
    expect(futureClosed(sessions, Date.UTC(2026, 11, 23, 12, 0) / 1000)).toBe('Closed')
    expect(futureClosed([], Date.UTC(2026, 11, 21, 15, 0) / 1000)).toBeNull()
  })
})

describe('the roll notice', () => {
  test('names the root and the new month: Rolled to MNQ Mar27', () => {
    expect(rollNotice('MNQ', '202612', '202703')).toBe('Rolled to MNQ Mar27')
    expect(monthName('202706')).toBe('Jun27')
  })

  test('is said once: only when the month changes from the one seen', () => {
    expect(rollNotice('MNQ', '202703', '202703')).toBeNull()
    let seen: string | null = null
    const said = ['202612', '202612', '202703', '202703', '202706'].flatMap((month) => {
      const text = rollNotice('MNQ', seen, month)
      seen = month
      return text ? [text] : []
    })
    expect(said).toEqual(['Rolled to MNQ Mar27', 'Rolled to MNQ Jun27'])
  })

  test('is not said the first time a month is seen, nor without one', () => {
    expect(rollNotice('MNQ', null, '202612')).toBeNull()
    expect(rollNotice('MNQ', '202612', undefined)).toBeNull()
  })
})

describe('what can be opened on a future (spec 72)', () => {
  test('the four indices in their three sizes', () => {
    for (const root of ['ES', 'MES', 'NES', 'NQ', 'MNQ', 'NNQ', 'RTY', 'M2K', 'N2K', 'YM', 'MYM', 'NDOW'])
      expect(futureOpenRefusal(`${root}1!`, false)).toBeNull()
  })

  test('any other future is charted only, and no option of any', () => {
    expect(futureOpenRefusal('CL1!', false)).toMatch(/^CL1! is charted only/)
    expect(futureOpenRefusal('CL1!', true)).toMatch(/charted only/)
    expect(futureOpenRefusal('MNQ1!', true)).toMatch(/Options on futures/)
  })
})
