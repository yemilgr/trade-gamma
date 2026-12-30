// The trading journal's performance curve (spec 82, ADR 0041): the net P&L
// realized, day by day, in dollars and over the capital the user entered,
// beside what the same money would have made in an index. Pure.

import { dateET, isWeekend, sessionLabelOf } from './time.ts'
import {
  betOf,
  closeDate,
  formatSigned,
  outcomeOf,
  tradesOfKind,
  type JournalTrade,
  type Kind,
  type TradeSetup,
} from './tradeJournal.ts'
import type { Candle } from './types.ts'

export const PERFORMANCE_PERIODS = { week: '1W', month: '1M', quarter: '3M', year: 'YTD', all: 'All' } as const
export type PerformancePeriod = keyof typeof PERFORMANCE_PERIODS

export const UNITS = { percent: '%', dollars: '$' } as const
export type Unit = keyof typeof UNITS

// The indexes, by the ETF whose price stands for each
export const INDEXES = { SPY: 'S&P 500 (SPY)', QQQ: 'Nasdaq-100 (QQQ)' } as const
export type IndexId = keyof typeof INDEXES
export const INDEX_IDS = Object.keys(INDEXES) as IndexId[]

// A deposit (over 0) or a withdrawal (under 0), as its day (ET) starts
export type Movement = { date: string; amount: number }

export type JournalCapital = {
  mode: 'paper' | 'live' | null
  // The journal's, ET; null while it is empty
  first_day: string | null
  // null until the user enters it
  starting: number | null
  // Oldest first
  movements: Movement[]
  // What the starting capital may have been; null if IB hasn't told enough
  proposed: number | null
}

export type Funds = { starting: number; movements: readonly Movement[] }

export const SIDES = { all: 'All sides', long: 'Long', short: 'Short' } as const
export type SideFilter = keyof typeof SIDES
export type SetupFilter = 'all' | 'unchecked' | TradeSetup

export type PerformanceFilters = {
  kind: Kind
  // null for all
  ticker: string | null
  side: SideFilter
  setup: SetupFilter
}

const dayOf = (date: string) => new Date(`${date}T12:00:00Z`)
const dateOf = (day: Date) => day.toISOString().slice(0, 10)

function addDays(date: string, days: number): string {
  const day = dayOf(date)
  day.setUTCDate(day.getUTCDate() + days)
  return dateOf(day)
}

// The same day some months before, or that month's last
function monthsBefore(date: string, months: number): string {
  const day = dayOf(date)
  const of = day.getUTCDate()
  day.setUTCDate(1)
  day.setUTCMonth(day.getUTCMonth() - months)
  const length = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + 1, 0)).getUTCDate()
  day.setUTCDate(Math.min(of, length))
  return dateOf(day)
}

/** A period's first day, back from today (ET dates); the journal's if it began later. */
export function periodStart(period: PerformancePeriod, today: string, journalDay: string): string {
  const first = {
    week: () => addDays(today, -6),
    month: () => addDays(monthsBefore(today, 1), 1),
    quarter: () => addDays(monthsBefore(today, 3), 1),
    year: () => `${today.slice(0, 4)}-01-01`,
    all: () => journalDay,
  }[period]()
  return first > journalDay ? first : journalDay
}

/** The ticker a trade counts for: an option's underlying. */
export const tickerOf = ({ underlying, symbol }: Pick<JournalTrade, 'underlying' | 'symbol'>) => underlying ?? symbol

/** The tickers of the closed trades of a kind, in order. */
export const tickersOf = (trades: readonly JournalTrade[], kind: Kind): string[] =>
  [...new Set(tradesOfKind(trades, kind).map(tickerOf))].sort()

/** The closed trades the filters leave, the last closed first. */
export const filteredTrades = (
  trades: readonly JournalTrade[],
  { kind, ticker, side, setup }: PerformanceFilters,
): JournalTrade[] =>
  tradesOfKind(trades, kind)
    .filter(
      (trade) =>
        (ticker === null || tickerOf(trade) === ticker) &&
        (side === 'all' || betOf(trade) === side) &&
        (setup === 'all' || (trade.setup ?? 'unchecked') === setup),
    )
    .sort((a, b) => b.closed! - a.closed! || b.opened - a.opened)

export const isFiltered = ({ kind, ticker, side, setup }: PerformanceFilters): boolean =>
  kind !== 'all' || ticker !== null || side !== 'all' || setup !== 'all'

/** The closed trades of a period, by the ET date of their close. */
export const tradesSince = (trades: readonly JournalTrade[], first: string): JournalTrade[] =>
  trades.filter((trade) => (closeDate(trade) ?? '') >= first)

// The P&L known of each date
function pnlByDate(trades: readonly JournalTrade[]): Map<string, number> {
  const byDate = new Map<string, number>()
  for (const trade of trades) {
    const date = closeDate(trade)
    if (date !== null && outcomeOf(trade) !== null) byDate.set(date, (byDate.get(date) ?? 0) + trade.pnl!)
  }
  return byDate
}

const sum = (values: Iterable<number>) => [...values].reduce((total, value) => total + value, 0)

/** What a curve is at each date of the axis; null from where there is none. */
export type Curve = { percent: (number | null)[]; dollars: (number | null)[] }

export type Performance = {
  // The day before the first, where every curve is 0, and each day of the
  // period: the weekdays, and the weekend's with a close
  dates: string[]
  // Each day's P&L
  pnl: number[]
  curve: Curve
  // The first day whose capital isn't over 0: no percentage from it on
  brokeOn: string | null
}

/**
 * The curve of the filtered trades from a day to today, over the capital of
 * the whole account: `all` are its trades, `filtered` those that count. With
 * no funds, in dollars alone.
 */
export function performanceOf(
  all: readonly JournalTrade[],
  filtered: readonly JournalTrade[],
  funds: Funds | null,
  first: string,
  today: string,
): Performance {
  const accountPnl = pnlByDate(all)
  const curvePnl = pnlByDate(filtered)
  const days: string[] = []
  for (let day = first; day <= today; day = addDays(day, 1)) {
    if (!isWeekend(day) || accountPnl.has(day)) days.push(day)
  }
  if (!days.length) days.push(today)

  const pnl = [0, ...days.map((day) => curvePnl.get(day) ?? 0)]
  const percent: (number | null)[] = [funds && 0]
  const dollars = [0]
  let growth = 1
  let total = 0
  let brokeOn: string | null = null
  days.forEach((day, n) => {
    total += pnl[n + 1]
    dollars.push(total)
    if (funds && brokeOn === null) {
      const capital = capitalOn(funds, accountPnl, day)
      if (capital > 0) growth *= 1 + pnl[n + 1] / capital
      else brokeOn = day
    }
    percent.push(funds && brokeOn === null ? (growth - 1) * 100 : null)
  })
  return { dates: [addDays(first, -1), ...days], pnl, curve: { percent, dollars }, brokeOn }
}

// What the account starts a day with: that day's movements in, its P&L not
function capitalOn({ starting, movements }: Funds, pnl: ReadonlyMap<string, number>, day: string): number {
  const moved = movements.filter(({ date }) => date <= day).map(({ amount }) => amount)
  const made = [...pnl].filter(([date]) => date < day).map(([, amount]) => amount)
  return starting + sum(moved) + sum(made)
}

export type Close = { date: string; close: number }

/** The closes of daily candles, oldest first. */
export const closesOf = (candles: readonly Candle[]): Close[] =>
  candles.map(({ time, close }) => ({ date: dateET(new Date(time * 1000)), close }))

/**
 * What the account's money would have made in an index over the same dates:
 * the capital the period starts with put in it at the close before, each
 * deposit buying and each withdrawal selling at the close before its day.
 * null without that first close.
 */
export function indexCurve(
  closes: readonly Close[],
  dates: readonly string[],
  all: readonly JournalTrade[],
  { starting, movements }: Funds,
): Curve | null {
  // Of the last session before a date, or with it
  const before = (date: string) => closes.findLast((each) => each.date < date)?.close
  const upTo = (date: string) => closes.findLast((each) => each.date <= date)?.close
  const first = dates[1]
  const base = before(first)
  if (base === undefined) return null

  let put = capitalOn({ starting, movements: movements.filter(({ date }) => date < first) }, pnlByDate(all), first)
  let units = put / base
  let sold = false
  const curve: Curve = { percent: [0], dollars: [0] }
  dates.slice(1).forEach((day, n) => {
    const close = upTo(day)!
    for (const { date, amount } of movements) {
      // Those of the days between too: a weekend's
      if (date < first || date > day || (n > 0 && date <= dates[n])) continue
      put += amount
      units += amount / before(date)!
    }
    // More taken out than it would be worth
    sold ||= units <= 0
    curve.percent.push((close / base - 1) * 100)
    curve.dollars.push(sold ? null : units * close - put)
  })
  return curve
}

/** The largest fall from the highest so far, in percent (0 or less); null if the curve breaks. */
export function maxDrawdown(percent: readonly (number | null)[]): number | null {
  let peak = 1
  let worst = 0
  for (const value of percent) {
    if (value === null) return null
    const growth = 1 + value / 100
    peak = Math.max(peak, growth)
    worst = Math.min(worst, (growth / peak - 1) * 100)
  }
  return worst
}

/** `−3.00 pts`; `--` with none. */
export const formatPoints = (points: number | null): string => formatSigned(points, ' pts')

/** `Mar 12`, of a date. */
export const shortDate = (date: string): string => sessionLabelOf(date).split(', ')[1]

/** Dollars typed (`10,000.50`, `$500`); null if they aren't an amount over 0. */
export function parseAmount(text: string): number | null {
  const typed = text.trim().replace(/^\$/, '')
  if (!/^(\d+|\d{1,3}(,\d{3})+)(\.\d*)?$/.test(typed)) return null
  const amount = Number(typed.replaceAll(',', ''))
  return amount > 0 && Number.isFinite(amount) ? amount : null
}
