import { afterEach, describe, expect, it } from 'vitest'
import {
  dayNote,
  journalMonth,
  loadJournalView,
  loadPerformanceLook,
  monthRange,
  saveJournalView,
  savePerformanceLook,
} from './journalCalendar.ts'
import { prefs } from './prefs.ts'
import type { JournalTrade } from './tradeJournal.ts'

const NOW = new Date('2026-12-29T17:00:00Z')

const closedAt = (closed: string | null, over: Partial<JournalTrade> = {}): JournalTrade => ({
  id: closed ?? 'held',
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
  opened: Date.parse('2026-11-02T10:00:00-05:00') / 1000,
  closed: closed === null ? null : Date.parse(closed) / 1000,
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
const on = (day: string, over: Partial<JournalTrade> = {}) => closedAt(`${day}T15:00:00-05:00`, over)

const dayOf = (month: ReturnType<typeof journalMonth>, date: string) =>
  month.weeks.flatMap(({ days }) => days).find((day) => day?.date === date)

describe('journalMonth', () => {
  it('puts each trade whole on the ET date of its close, and in no other month', () => {
    const month = journalMonth(
      [on('2026-12-28'), closedAt('2026-12-30T01:00:00Z'), on('2026-11-30'), closedAt(null)],
      '2026-12-01',
    )

    expect(month.trades).toHaveLength(2)
    expect(dayOf(month, '2026-12-28')?.figures).toMatchObject({ trades: 1, pnl: 100, totalR: 1 })
    // 20:00 ET of the 29th
    expect(dayOf(month, '2026-12-29')?.trades).toHaveLength(1)
    expect(dayOf(month, '2026-12-30')?.trades).toEqual([])
  })

  it('has weeks from Monday that add up to the month, blank in the months beside it', () => {
    const trades = [on('2026-12-01', { pnl: 10 }), on('2026-12-31', { pnl: 20 }), on('2027-01-01', { pnl: 40 })]
    const { weeks } = journalMonth(trades, '2026-12-01')

    expect(weeks).toHaveLength(5)
    expect(weeks[0].days.map((day) => day?.date ?? null)).toEqual([
      null,
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
    ])
    expect(weeks.map(({ figures }) => figures.pnl)).toEqual([10, 0, 0, 0, 20])
    expect(weeks[4].days[4]).toBeNull()
  })

  it('has weekend columns only with a close on one', () => {
    expect(journalMonth([on('2026-12-28')], '2026-12-01').weekends).toBe(false)

    const sunday = journalMonth([closedAt('2026-12-27T19:00:00-05:00', { sec_type: 'FUT' })], '2026-12-01')
    expect(sunday.weekends).toBe(true)
    expect(sunday.weeks[3].days).toHaveLength(7)
    expect(sunday.weeks[3].figures.trades).toBe(1)
  })

  it('has no empty week for a month that starts on a weekend', () => {
    // August 2026 starts on a Saturday
    const { weeks } = journalMonth([], '2026-08-01')
    expect(weeks[0].days[0]?.date).toBe('2026-08-03')
  })

  it('measures each day against the largest', () => {
    const month = journalMonth(
      [on('2026-12-01', { pnl: 50 }), on('2026-12-02', { pnl: -200 }), on('2026-12-03', { pnl: 0 })],
      '2026-12-01',
    )
    const strength = (date: string) => dayOf(month, date)?.strength

    expect(strength('2026-12-01')).toBe(0.25)
    expect(strength('2026-12-02')).toBe(-1)
    expect(strength('2026-12-03')).toBe(0)
    expect(strength('2026-12-04')).toBe(0)
  })

  it('leaves incomplete trades out of the day, but keeps them on it', () => {
    const month = journalMonth(
      [
        on('2026-12-01', { risk: null }),
        on('2026-12-01'),
        on('2026-12-01', { incomplete: true, pnl: null }),
        on('2026-12-02', { incomplete: true, pnl: null }),
      ],
      '2026-12-01',
    )
    const first = dayOf(month, '2026-12-01')!
    const second = dayOf(month, '2026-12-02')!

    expect(first).toMatchObject({ leftOut: 1, figures: { trades: 2, withR: 1, totalR: 1 } })
    expect(dayNote(first)).toBe('1 of 2 with a stop\n1 trade is not in the figures')
    expect(second).toMatchObject({ leftOut: 1, strength: 0, figures: { trades: 0 } })
    expect(dayNote({ figures: dayOf(month, '2026-12-03')!.figures, leftOut: 0 })).toBeNull()
  })
})

describe('monthRange', () => {
  it('goes from the first close to now', () => {
    expect(monthRange([on('2026-12-28'), on('2026-10-05'), closedAt(null)], NOW)).toEqual({
      first: '2026-10-01',
      last: '2026-12-01',
    })
    expect(monthRange([], NOW)).toEqual({ first: '2026-12-01', last: '2026-12-01' })
  })
})

describe('the view kept', () => {
  afterEach(() => prefs.remove('journal'))

  it('is the list until another is used', () => {
    expect(loadJournalView()).toBe('list')
    saveJournalView('calendar')
    expect(loadJournalView()).toBe('calendar')
    prefs.set('journal', { version: 1, view: 'year' })
    expect(loadJournalView()).toBe('list')
  })
})

describe('the performance look', () => {
  afterEach(() => prefs.remove('journal'))

  it('is in percent with both indexes, and is kept beside the view', () => {
    expect(loadPerformanceLook()).toEqual({ unit: 'percent', indexes: ['SPY', 'QQQ'] })
    saveJournalView('performance')
    savePerformanceLook({ unit: 'dollars', indexes: [] })
    expect(loadPerformanceLook()).toEqual({ unit: 'dollars', indexes: [] })
    saveJournalView('list')
    expect(loadPerformanceLook().unit).toBe('dollars')
    expect(loadJournalView()).toBe('list')
  })
})
