import { describe, expect, it } from 'vitest'
import type { Signal } from './detectors.ts'
import {
  betOf,
  byDay,
  byHour,
  bySetup,
  closedTrades,
  figuresOf,
  formatPercent,
  formatR,
  formatRate,
  hourOf,
  journalTarget,
  outcomeOf,
  resultPercent,
  setupOf,
  tapeOf,
  uncheckedTrades,
  type JournalTrade,
} from './tradeJournal.ts'

const at = (iso: string) => Date.parse(iso) / 1000
// A Tuesday, 12:00 ET
const NOW = new Date('2026-12-29T17:00:00Z')

const trade = (over: Partial<JournalTrade> = {}): JournalTrade => ({
  id: 'a.1',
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
  opened: at('2026-12-29T10:00:00-05:00'),
  closed: at('2026-12-29T10:30:00-05:00'),
  incomplete: false,
  entry_unknown: false,
  expired: false,
  pnl: 100,
  cost: 6000,
  risk: 100,
  setup: 'E1',
  setup_chosen: false,
  ...over,
})

describe('outcomeOf', () => {
  it('is a scratch within 0.1R of zero, and with no stop only at zero', () => {
    expect(outcomeOf(trade({ pnl: -10 }))).toBe('scratch')
    expect(outcomeOf(trade({ pnl: -11 }))).toBe('loss')
    expect(outcomeOf(trade({ pnl: 11 }))).toBe('win')
    expect(outcomeOf(trade({ pnl: -1, risk: null }))).toBe('loss')
    expect(outcomeOf(trade({ pnl: 0, risk: null }))).toBe('scratch')
  })

  it('is not known while held, incomplete or without its P&L', () => {
    expect(outcomeOf(trade({ closed: null }))).toBeNull()
    expect(outcomeOf(trade({ incomplete: true }))).toBeNull()
    expect(outcomeOf(trade({ pnl: null }))).toBeNull()
  })
})

describe('resultPercent', () => {
  it('is the P&L over the cost, its sign the gain whichever the side', () => {
    expect(resultPercent(trade({ pnl: 75 }))).toBe(1.25)
    expect(resultPercent(trade({ side: 'short', pnl: -24 }))).toBe(-0.4)
    expect(formatPercent(1.25)).toBe('+1.25%')
    expect(formatPercent(-0.4)).toBe('−0.40%')
  })

  it('is not known without the cost or the P&L', () => {
    expect(resultPercent(trade({ cost: null }))).toBeNull()
    expect(resultPercent(trade({ pnl: null }))).toBeNull()
    expect(formatPercent(null)).toBe('--')
  })
})

describe('figuresOf', () => {
  it('leaves scratches out of the win rate, and trades with no stop out of the average R', () => {
    const figures = figuresOf([
      trade({ pnl: 200 }),
      trade({ pnl: -100 }),
      trade({ pnl: 5 }),
      trade({ pnl: 50, risk: null }),
      trade({ incomplete: true, pnl: null }),
    ])

    expect(figures.trades).toBe(4)
    expect(figures.winRate).toBeCloseTo(2 / 3)
    expect(figures.withR).toBe(3)
    expect(figures.averageR).toBeCloseTo(1.05 / 3)
    expect(figures.totalR).toBeCloseTo(1.05)
    expect(figures.pnl).toBe(155)
    expect(figures.profitFactor).toBeCloseTo(2.55)
  })

  it('counts what a trade with its entry unknown made, but not in the average R nor in an hour', () => {
    const trades = [trade({ pnl: 200 }), trade({ entry_unknown: true, pnl: -300, risk: null, setup: null })]

    expect(figuresOf(trades)).toMatchObject({ trades: 2, winRate: 0.5, averageR: 2, withR: 1, pnl: -100 })
    expect(byHour(trades).map(({ name }) => name)).toEqual(['9:30–10:30', 'Unknown'])
    expect(uncheckedTrades(trades, NOW)).toEqual([])
  })

  it('has no rates with nothing to work them out from', () => {
    expect(figuresOf([])).toEqual({ trades: 0, winRate: null, averageR: null, totalR: null, withR: 0, pnl: 0, profitFactor: null })
  })
})

describe('closedTrades', () => {
  const closedOn = (day: string, over: Partial<JournalTrade> = {}) =>
    trade({ id: day, closed: at(`${day}T15:00:00-05:00`), ...over })
  const all = [closedOn('2026-11-30'), closedOn('2026-12-24'), closedOn('2026-12-28'), closedOn('2026-12-29')]
  const days = (period: 'today' | 'week' | 'month' | 'all') => closedTrades(all, period, 'all', NOW).map(({ id }) => id)

  it('takes those closed in the period, the last first', () => {
    expect(days('today')).toEqual(['2026-12-29'])
    expect(days('week')).toEqual(['2026-12-29', '2026-12-28'])
    expect(days('month')).toEqual(['2026-12-29', '2026-12-28', '2026-12-24'])
    expect(days('all')).toHaveLength(4)
    expect(closedTrades([trade({ closed: null })], 'all', 'all', NOW)).toEqual([])
  })

  it('counts a Sunday in the week of the Monday before', () => {
    const sunday = new Date('2027-01-03T17:00:00Z')
    expect(closedTrades(all, 'week', 'all', sunday).map(({ id }) => id)).toEqual(['2026-12-29', '2026-12-28'])
  })

  it('takes one kind of instrument', () => {
    const mixed = [trade(), trade({ sec_type: 'OPT' }), trade({ sec_type: 'FUT' })]
    expect(closedTrades(mixed, 'all', 'options', NOW).map((one) => one.sec_type)).toEqual(['OPT'])
    expect(closedTrades(mixed, 'all', 'futures', NOW).map((one) => one.sec_type)).toEqual(['FUT'])
    expect(closedTrades(mixed, 'all', 'shares', NOW).map((one) => one.sec_type)).toEqual(['STK'])
  })
})

describe('the groups', () => {
  it('has hours from the open, by the entry', () => {
    const hour = (time: string) => hourOf({ opened: at(`2026-12-29T${time}:00-05:00`), entry_unknown: false })
    expect(hour('09:29')).toBe('Pre-market')
    expect(hour('09:30')).toBe('9:30–10:30')
    expect(hour('10:30')).toBe('10:30–11:30')
    expect(hour('15:59')).toBe('15:30–16:00')
    expect(hour('16:00')).toBe('After hours')
  })

  it('shows only those with trades counted, in order', () => {
    const trades = [
      trade({ opened: at('2026-12-29T11:00:00-05:00'), setup: null }),
      trade({ setup: 'none' }),
      trade({ opened: at('2026-12-29T14:00:00-05:00'), incomplete: true, setup: 'E4' }),
      trade(),
    ]
    expect(byHour(trades).map(({ name, figures }) => [name, figures.trades])).toEqual([
      ['9:30–10:30', 2],
      ['10:30–11:30', 1],
    ])
    expect(bySetup(trades).map(({ name }) => name)).toEqual(['E1', 'No setup', 'Not checked'])
  })
})

describe('the setup of a trade', () => {
  const opened = at('2026-12-29T10:00:00-05:00')
  const signal = (secondsBefore: number, over: Partial<Signal> = {}): Signal => ({
    rule: 'E2',
    direction: 'long',
    level: { name: 'VWAP', price: 600 },
    time: opened - secondsBefore,
    entry: 600,
    stop: 599,
    target: null,
    invalidation: { level: 'VWAP', side: 'below', label: 'VWAP' } as unknown as Signal['invalidation'],
    regime: null,
    blocked: [],
    ...over,
  })

  it('is the last one confirmed its way in the 5 minutes before', () => {
    expect(setupOf(trade(), [signal(300, { rule: 'E1' }), signal(60)], [])).toBe('E2')
    expect(setupOf(trade(), [signal(301)], [])).toBe('none')
    expect(setupOf(trade(), [signal(-1)], [])).toBe('none')
    expect(setupOf(trade(), [signal(60, { direction: 'short' })], [])).toBe('none')
    expect(setupOf(trade(), [signal(60, { blocked: ['N1'] })], [])).toBe('none')
  })

  it('goes by the way it bets on the ticker: a put bought is short', () => {
    const put = trade({ sec_type: 'OPT', right: 'P' })
    expect(betOf(put)).toBe('short')
    expect(betOf({ ...put, side: 'short' })).toBe('long')
    expect(setupOf(put, [signal(60, { direction: 'short' })], [])).toBe('E2')
  })

  it('is otherwise the rule of the recommendation it took', () => {
    const card = { symbol: 'SPY', direction: 'long' as const, rule: 'E3, S1', time: opened - 900 }
    expect(setupOf(trade(), [], [card])).toBe('E3')
    expect(setupOf(trade(), [], [{ ...card, symbol: 'QQQ' }])).toBe('none')
    expect(setupOf(trade(), [], [{ ...card, time: opened + 1 }])).toBe('none')
    // Another trade took it first
    expect(setupOf(trade(), [], [card], [trade({ id: 'b', opened: opened - 600 })])).toBe('none')
  })

  it('is looked for in the trades entered today with none', () => {
    const today = trade({ id: 'today', setup: null, closed: null })
    const others = [
      trade(),
      trade({ setup: null, incomplete: true }),
      trade({ setup: null, opened: at('2026-12-28T10:00:00-05:00') }),
      trade({ setup: null, underlying: null }),
    ]
    expect(uncheckedTrades([today, ...others], NOW)).toEqual([today])
  })
})

describe('journalTarget', () => {
  const call = trade({ sec_type: 'OPT', expiry: '20261229', strike: 600, right: 'C' })

  it('is the contract, or its ticker once it has expired', () => {
    expect(journalTarget(call, NOW)).toMatchObject({ kind: 'contract', contract: { conId: 7, symbol: 'SPY' } })
    expect(journalTarget({ ...call, expiry: '20261228' }, NOW)).toEqual({ kind: 'ticker', symbol: 'SPY' })
    expect(journalTarget(trade(), NOW)).toEqual({ kind: 'ticker', symbol: 'SPY' })
  })
})

describe('the formats', () => {
  it('signs R and rounds a rate', () => {
    expect(formatR(1.254)).toBe('+1.25R')
    expect(formatR(-0.4)).toBe('−0.40R')
    expect(formatR(-0.001)).toBe('+0.00R')
    expect(formatR(null)).toBe('--')
    expect(formatRate(2 / 3)).toBe('67%')
    expect(formatRate(null)).toBe('--')
  })
})

describe('byDay', () => {
  it('groups by the ET date of the close, in the order given, with its figures', () => {
    const days = byDay([
      trade({ id: 'b', closed: at('2026-12-29T11:00:00-05:00'), pnl: 50 }),
      trade({ id: 'a', pnl: -100 }),
      trade({ id: 'c', opened: at('2026-12-28T15:00:00-05:00'), closed: at('2026-12-28T15:30:00-05:00') }),
    ])
    expect(days.map(({ date, trades }) => [date, trades.map(({ id }) => id)])).toEqual([
      ['2026-12-29', ['b', 'a']],
      ['2026-12-28', ['c']],
    ])
    expect(days[0].figures.pnl).toBe(-50)
  })
})

describe('tapeOf', () => {
  it('has the known results, the first closed first, with no size without a stop', () => {
    const bars = tapeOf([
      trade({ id: 'b', closed: at('2026-12-29T11:00:00-05:00'), pnl: -100 }),
      trade({ id: 'a', risk: null }),
      trade({ id: 'incomplete', incomplete: true }),
    ])
    expect(bars.map(({ trade: { id }, outcome, r }) => [id, outcome, r])).toEqual([
      ['a', 'win', null],
      ['b', 'loss', -1],
    ])
  })
})
