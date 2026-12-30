import { describe, expect, it } from 'vitest'
import {
  filteredTrades,
  indexCurve,
  maxDrawdown,
  parseAmount,
  performanceOf,
  periodStart,
  shortDate,
  tickersOf,
  type Close,
} from './performanceCurve.ts'
import type { JournalTrade } from './tradeJournal.ts'

const closed = (day: string, pnl: number | null, over: Partial<JournalTrade> = {}): JournalTrade => ({
  id: `${day}${pnl}`,
  con_id: 7,
  symbol: 'SPY',
  sec_type: 'STK',
  underlying: 'SPY',
  expiry: null,
  strike: null,
  right: null,
  side: 'long',
  quantity: 10,
  entry: 600,
  exit: 601,
  opened: Date.parse(`${day}T10:00:00-05:00`) / 1000,
  closed: Date.parse(`${day}T15:00:00-05:00`) / 1000,
  incomplete: false,
  entry_unknown: false,
  expired: false,
  pnl,
  cost: 6000,
  risk: 100,
  setup: 'E1',
  setup_chosen: false,
  ...over,
})
// Monday 2026-12-07 to Friday the 11th
const MONDAY = '2026-12-07'
const FRIDAY = '2026-12-11'
const funds = (movements: { date: string; amount: number }[] = [], starting = 10_000) => ({ starting, movements })
const last = <T>(values: readonly T[]) => values.at(-1)!

describe('periodStart', () => {
  it('counts back from today, never before the journal', () => {
    const of = (period: Parameters<typeof periodStart>[0], today = '2026-12-30', journal = '2026-01-02') =>
      periodStart(period, today, journal)
    expect(of('week')).toBe('2026-12-24')
    expect(of('month')).toBe('2026-12-01')
    expect(of('quarter')).toBe('2026-10-01')
    expect(of('year')).toBe('2026-01-02')
    expect(of('all')).toBe('2026-01-02')
    expect(of('year', '2027-02-01')).toBe('2027-01-01')
    // From February's last day
    expect(of('month', '2026-03-31')).toBe('2026-03-01')
  })
})

describe('performanceOf', () => {
  const trades = [closed(MONDAY, 1_000), closed(FRIDAY, -1_000)]

  it('chains the days over what each starts with, a deposit being no gain', () => {
    for (const movements of [
      [{ date: FRIDAY, amount: 9_000 }],
      // On a day with no trades, and in two
      [
        { date: '2026-12-09', amount: 10_000 },
        { date: '2026-12-09', amount: -1_000 },
      ],
    ]) {
      const { curve } = performanceOf(trades, trades, funds(movements), MONDAY, FRIDAY)
      expect(last(curve.percent)).toBeCloseTo(4.5)
      expect(last(curve.dollars)).toBe(0)
    }
  })

  it('has a point for the start and each weekday, flat with no closes, and a weekend day only with one', () => {
    const { dates, curve, pnl } = performanceOf(trades, trades, funds(), MONDAY, FRIDAY)
    expect(dates).toEqual(['2026-12-06', MONDAY, '2026-12-08', '2026-12-09', '2026-12-10', FRIDAY])
    expect(curve.dollars).toEqual([0, 1000, 1000, 1000, 1000, 0])
    expect(pnl).toEqual([0, 1000, 0, 0, 0, -1000])

    const sunday = [closed('2026-12-13', 5)]
    expect(performanceOf(sunday, sunday, null, FRIDAY, '2026-12-14').dates.slice(1)).toEqual([
      FRIDAY,
      '2026-12-13',
      '2026-12-14',
    ])
  })

  it('with no movements nor filters is the P&L over what the period starts with', () => {
    const all = [closed('2026-11-02', 2_000), closed(MONDAY, 300), closed('2026-12-08', 300)]
    const { curve } = performanceOf(all, all, funds(), MONDAY, FRIDAY)
    expect(last(curve.percent)).toBeCloseTo((600 / 12_000) * 100)
  })

  it('is over the whole account when filtered, and in dollars its parts add up', () => {
    const shares = closed(MONDAY, 1_000)
    const option = closed('2026-12-08', 1_100, { sec_type: 'OPT' })
    const all = [shares, option]
    const of = (part: JournalTrade[]) => performanceOf(all, part, funds(), MONDAY, FRIDAY).curve
    expect(last(of([option]).percent)).toBeCloseTo(10)
    expect(last(of([shares]).dollars)! + last(of([option]).dollars)!).toBe(last(of(all).dollars))
  })

  it('leaves out the incomplete ones, and counts those whose entry is unknown', () => {
    const all = [closed(MONDAY, 50, { incomplete: true }), closed(MONDAY, 100, { entry_unknown: true }), closed(MONDAY, null)]
    expect(last(performanceOf(all, all, funds(), MONDAY, FRIDAY).curve.dollars)).toBe(100)
  })

  it('has no percentage from the day the capital is not over 0, nor with none entered', () => {
    const broke = performanceOf(trades, trades, funds([{ date: '2026-12-09', amount: -11_000 }]), MONDAY, FRIDAY)
    expect(broke.brokeOn).toBe('2026-12-09')
    expect(broke.curve.percent).toEqual([0, 10, 10, null, null, null].map((v) => (v === 10 ? expect.closeTo(10) : v)))
    expect(last(broke.curve.dollars)).toBe(0)

    const { curve, brokeOn } = performanceOf(trades, trades, null, MONDAY, FRIDAY)
    expect(curve.percent.every((value) => value === null)).toBe(true)
    expect(brokeOn).toBeNull()
  })
})

describe('indexCurve', () => {
  const closes: Close[] = [
    { date: '2026-12-04', close: 100 },
    { date: MONDAY, close: 110 },
    { date: '2026-12-08', close: 120 },
    // None on the 9th
    { date: '2026-12-10', close: 60 },
  ]
  const dates = ['2026-12-06', MONDAY, '2026-12-08', '2026-12-09', '2026-12-10', FRIDAY]

  it('starts from the close before the period, and repeats the last with no session', () => {
    const curve = indexCurve(closes, dates, [], funds())!
    expect(curve.percent.map((value) => Math.round(value!))).toEqual([0, 10, 20, 20, -40, -40])
    expect(curve.dollars.map((value) => Math.round(value!))).toEqual([0, 1000, 2000, 2000, -4000, -4000])
  })

  it('buys with a deposit at the close before its day', () => {
    const { percent, dollars } = indexCurve(closes, dates, [], funds([{ date: '2026-12-09', amount: 12_000 }]))!
    // 100 units, and 100 more at 120
    expect(dollars.map((value) => Math.round(value!))).toEqual([0, 1000, 2000, 2000, -10000, -10000])
    expect(last(percent)).toBeCloseTo(-40)
  })

  it('starts with what the account had made and moved before the period, a movement on its first day once', () => {
    const all = [closed('2026-11-02', 1_000)]
    const moved = funds([
      { date: '2026-11-03', amount: 4_000 },
      { date: MONDAY, amount: 5_000 },
    ])
    expect(indexCurve(closes, dates, all, moved)!.dollars[1]).toBeCloseTo(2_000)
  })

  it('counts a weekend movement on the next day there is', () => {
    const week = ['2026-12-03', '2026-12-04', MONDAY]
    const history = [{ date: '2026-12-03', close: 100 }, ...closes]
    const { dollars } = indexCurve(history, week, [], funds([{ date: '2026-12-05', amount: 10_000 }]))!
    expect(last(dollars)).toBeCloseTo(2_000)
  })

  it('ends once more is taken out than it would be worth, and is none without its first close', () => {
    const { percent, dollars } = indexCurve(closes, dates, [], funds([{ date: FRIDAY, amount: -7_000 }]))!
    expect(dollars.slice(-2)).toEqual([expect.closeTo(-4000), null])
    expect(last(percent)).toBeCloseTo(-40)
    expect(indexCurve(closes.slice(1), dates, [], funds())).toBeNull()
  })
})

it('takes the drawdown from the highest so far, the start included', () => {
  expect(maxDrawdown([0, 10, -1, 20, 14])).toBeCloseTo(-10)
  expect(maxDrawdown([0, -5, -2])).toBeCloseTo(-5)
  expect(maxDrawdown([0, 1, 2])).toBe(0)
  expect(maxDrawdown([0, 1, null])).toBeNull()
})

it('filters by ticker, side and setup together', () => {
  const put = closed(MONDAY, 1, { sec_type: 'OPT', symbol: 'QQQ', underlying: 'QQQ', right: 'P', setup: null })
  const all = [closed(MONDAY, 2), put]
  const every = { kind: 'all', ticker: null, side: 'all', setup: 'all' } as const
  expect(filteredTrades(all, every)).toHaveLength(2)
  expect(filteredTrades(all, { ...every, side: 'short' })).toEqual([put])
  expect(filteredTrades(all, { ...every, setup: 'unchecked', ticker: 'QQQ' })).toEqual([put])
  expect(filteredTrades(all, { ...every, setup: 'E1', ticker: 'QQQ' })).toEqual([])
  expect(tickersOf(all, 'options')).toEqual(['QQQ'])
})

it('reads the amounts typed and writes the dates', () => {
  expect(['10,000.50', '$500', '1000'].map(parseAmount)).toEqual([10_000.5, 500, 1000])
  expect(['', '0', '-5', '1,00', 'abc', '1e5'].map(parseAmount)).toEqual(Array(6).fill(null))
  expect(shortDate('2026-03-12')).toBe('Mar 12')
})
