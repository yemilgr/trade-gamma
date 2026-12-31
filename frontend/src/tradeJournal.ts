// The trading journal (spec 77, ADR 0038): the account's trades (Round Trips,
// flat to flat) as the backend keeps them, their figures by period, hour of
// entry and setup, and which setup a trade was entered on. Pure.

import { tradeTarget, type RowTarget } from './account.ts'
import type { Detection } from './detectors.ts'
import { clockOf, dateET, minuteET } from './time.ts'
import type { Instrument } from './types.ts'

export const SETUPS = ['E1', 'E2', 'E3', 'E4', 'none'] as const
export type TradeSetup = (typeof SETUPS)[number]

export type JournalTrade = Instrument & {
  // Of its first execution
  id: string
  con_id: number
  // Of what was held: a put bought is long
  side: 'long' | 'short'
  // How many were entered in all, and the mean prices in and out
  quantity: number
  entry: number | null
  exit: number | null
  // Unix seconds; closed is null while it is held
  opened: number
  closed: number | null
  // The executions kept don't add up to it: in no figure
  incomplete: boolean
  // Held before the journal knew of it: its P&L is IB's, but when and at what
  // price it was entered isn't known
  entry_unknown: boolean
  // An option held to its expiration
  expired: boolean
  // Net of commissions; null while held, or not known
  pnl: number | null
  // What all that was entered was for, in dollars; null if the entry isn't known
  cost: number | null
  // What its first stop risked, in dollars (1R); null with none
  risk: number | null
  // null while nobody has looked
  setup: TradeSetup | null
  // Whether the user said it
  setup_chosen: boolean
}

export type TradingJournal = { mode: 'paper' | 'live' | null; trades: JournalTrade[] }
export type TradingJournalMessage = { type: 'trading_journal' }

export const PERIODS = { today: 'Today', week: 'This week', month: 'This month', all: 'All' } as const
export type Period = keyof typeof PERIODS
export const KINDS = { all: 'All', shares: 'Shares', options: 'Options', futures: 'Futures' } as const
export type Kind = keyof typeof KINDS

// A result this close to zero, in R, neither wins nor loses
const SCRATCH_R = 0.1
// A setup confirmed longer than this before the entry wasn't what it was taken on
const SETUP_SECONDS = 5 * 60
const OPEN = 9 * 60 + 30
const CLOSE = 16 * 60

/** The result in multiples of what was risked; null with no stop or no P&L. */
export const resultR = ({ pnl, risk }: Pick<JournalTrade, 'pnl' | 'risk'>): number | null =>
  pnl === null || risk === null || risk <= 0 ? null : pnl / risk

/** The result as a percentage of what was entered; null with no cost or no P&L. */
export const resultPercent = ({ pnl, cost }: Pick<JournalTrade, 'pnl' | 'cost'>): number | null =>
  pnl === null || cost === null || cost <= 0 ? null : (pnl / cost) * 100

export type Outcome = 'win' | 'loss' | 'scratch'

/** How a trade ended; null if it isn't known, so it is in no figure. */
export function outcomeOf(trade: JournalTrade): Outcome | null {
  if (trade.closed === null || trade.incomplete || trade.pnl === null) return null
  const r = resultR(trade)
  if (r === null ? trade.pnl === 0 : Math.abs(r) <= SCRATCH_R + 1e-9) return 'scratch'
  return trade.pnl > 0 ? 'win' : 'loss'
}

// The first day (2026-12-28) a period has, of the one now falls in
function firstDay(period: Period, now: Date): string {
  const today = dateET(now)
  if (period === 'all') return ''
  if (period === 'today') return today
  if (period === 'month') return `${today.slice(0, 7)}-01`
  const day = new Date(`${today}T12:00:00Z`)
  // From its Monday
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7))
  return day.toISOString().slice(0, 10)
}

const kindOf = ({ sec_type }: Instrument): Kind =>
  sec_type === 'OPT' ? 'options' : sec_type === 'FUT' ? 'futures' : 'shares'

/** The date (2026-12-28, ET) a trade was closed, the day it all counts on; null while held. */
export const closeDate = ({ closed }: Pick<JournalTrade, 'closed'>): string | null =>
  closed === null ? null : dateET(new Date(closed * 1000))

/** The closed trades of a kind. */
export const tradesOfKind = (trades: readonly JournalTrade[], kind: Kind): JournalTrade[] =>
  trades.filter((trade) => trade.closed !== null && (kind === 'all' || kindOf(trade) === kind))

/** The trades closed in a period (by ET dates) of a kind, the last closed first. */
export function closedTrades(trades: readonly JournalTrade[], period: Period, kind: Kind, now: Date): JournalTrade[] {
  const first = firstDay(period, now)
  return tradesOfKind(trades, kind)
    .filter((trade) => (closeDate(trade) ?? '') >= first)
    .sort((a, b) => b.closed! - a.closed! || b.opened - a.opened)
}

export type Figures = {
  trades: number
  // Of the ones that won or lost, 0 to 1; null with none
  winRate: number | null
  // Over the withR that had a stop
  averageR: number | null
  totalR: number | null
  withR: number
  pnl: number
  // What was won over what was lost; null with nothing lost
  profitFactor: number | null
}

/** The figures of the trades whose result is known. */
export function figuresOf(trades: readonly JournalTrade[]): Figures {
  const known = trades.filter((trade) => outcomeOf(trade) !== null)
  const wins = known.filter((trade) => outcomeOf(trade) === 'win').length
  const losses = known.filter((trade) => outcomeOf(trade) === 'loss').length
  const rs = known.flatMap((trade) => resultR(trade) ?? [])
  const sum = (values: number[]) => values.reduce((total, value) => total + value, 0)
  const pnls = known.map((trade) => trade.pnl!)
  const lost = -sum(pnls.filter((pnl) => pnl < 0))
  return {
    trades: known.length,
    winRate: wins + losses ? wins / (wins + losses) : null,
    averageR: rs.length ? sum(rs) / rs.length : null,
    totalR: rs.length ? sum(rs) : null,
    withR: rs.length,
    pnl: sum(pnls),
    profitFactor: lost > 0 ? sum(pnls.filter((pnl) => pnl > 0)) / lost : null,
  }
}

export type Group = { name: string; figures: Figures }

function grouped(trades: readonly JournalTrade[], order: readonly string[], nameOf: (trade: JournalTrade) => string): Group[] {
  return order.flatMap((name) => {
    const figures = figuresOf(trades.filter((trade) => nameOf(trade) === name))
    return figures.trades ? [{ name, figures }] : []
  })
}

// 9:30–10:30 and on to the close, an hour each but the last
const HOURS = Array.from({ length: Math.ceil((CLOSE - OPEN) / 60) }, (_, n) => {
  const start = OPEN + n * 60
  return `${clockOf(start)}–${clockOf(Math.min(start + 60, CLOSE))}`
})
const PRE_MARKET = 'Pre-market'
const AFTER_HOURS = 'After hours'
const UNKNOWN = 'Unknown'

/** The hour a trade was entered in, ET, in hours from the open. */
export function hourOf({ opened, entry_unknown }: Pick<JournalTrade, 'opened' | 'entry_unknown'>): string {
  if (entry_unknown) return UNKNOWN
  const minute = minuteET(opened)
  if (minute < OPEN) return PRE_MARKET
  return minute >= CLOSE ? AFTER_HOURS : HOURS[Math.floor((minute - OPEN) / 60)]
}

/** The figures by hour of entry, in order; only the hours with trades. */
export const byHour = (trades: readonly JournalTrade[]): Group[] =>
  grouped(trades, [PRE_MARKET, ...HOURS, AFTER_HOURS, UNKNOWN], hourOf)

export type Day = {
  // 2026-12-28, ET
  date: string
  // In the order given
  trades: JournalTrade[]
  figures: Figures
}

/** Closed trades by the date they were closed on, in the order each date first appears. */
export function byDay(trades: readonly JournalTrade[]): Day[] {
  const dates = new Map<string, JournalTrade[]>()
  for (const trade of trades) {
    const date = closeDate(trade)
    if (date === null) continue
    const ofDate = dates.get(date)
    if (ofDate) ofDate.push(trade)
    else dates.set(date, [trade])
  }
  return [...dates].map(([date, ofDate]) => ({ date, trades: ofDate, figures: figuresOf(ofDate) }))
}

export type TapeBar = {
  trade: JournalTrade
  outcome: Outcome
  // null with no stop: it has no size
  r: number | null
}

/** The trades whose result is known, the first closed first. */
export const tapeOf = (trades: readonly JournalTrade[]): TapeBar[] =>
  trades
    .flatMap((trade) => {
      const outcome = outcomeOf(trade)
      return outcome === null ? [] : [{ trade, outcome, r: resultR(trade) }]
    })
    .sort((a, b) => a.trade.closed! - b.trade.closed! || a.trade.opened - b.trade.opened)

/** What a trade's setup is called. */
export const setupName = (setup: TradeSetup | null): string =>
  setup === null ? 'Not checked' : setup === 'none' ? 'No setup' : setup

/** The figures by setup; only those with trades. */
export const bySetup = (trades: readonly JournalTrade[]): Group[] =>
  grouped(trades, [...SETUPS, null].map(setupName), ({ setup }) => setupName(setup))

/** Which way a trade bets on its ticker: a put bought is short. */
export function betOf({ side, right }: Pick<JournalTrade, 'side' | 'right'>): 'long' | 'short' {
  if (right !== 'P') return side
  return side === 'long' ? 'short' : 'long'
}

/**
 * The trades entered today whose setup nobody has looked at, but for those
 * whose entry isn't known.
 */
export const uncheckedTrades = (trades: readonly JournalTrade[], now: Date): JournalTrade[] =>
  trades.filter(
    (trade) =>
      trade.setup === null &&
      !trade.incomplete &&
      !trade.entry_unknown &&
      trade.underlying !== null &&
      dateET(new Date(trade.opened * 1000)) === dateET(now),
  )

// A recommendation taken: its ticker, side and rule, and when it was made (Unix seconds)
export type TakenCard = { symbol: string; direction: 'long' | 'short'; rule: string; time: number }

/**
 * The setup a trade was entered on: the last one the detectors confirmed its
 * way, blocked by nothing, in the 5 minutes before; else the rule of the
 * recommendation taken with it; else none.
 */
export function setupOf(
  trade: JournalTrade,
  signals: Detection['signals'],
  taken: readonly TakenCard[],
  trades: readonly JournalTrade[] = [],
): TradeSetup {
  const bet = betOf(trade)
  const signal = signals.findLast(
    ({ direction, blocked, time }) =>
      direction === bet && !blocked.length && time <= trade.opened && time >= trade.opened - SETUP_SECONDS,
  )
  if (signal) return signal.rule
  const card = taken
    .filter(({ symbol, direction, time }) => symbol === trade.underlying && direction === bet && time <= trade.opened)
    // Taken by this trade, and not by one entered before it
    .filter(
      ({ time }) =>
        !trades.some(
          (other) =>
            !other.entry_unknown &&
            other.underlying === trade.underlying &&
            betOf(other) === bet &&
            other.opened >= time &&
            other.opened < trade.opened,
        ),
    )
    .sort((a, b) => b.time - a.time)[0]
  return ((card?.rule.match(/\bE[1-4]\b/) ?? [])[0] as TradeSetup | undefined) ?? 'none'
}

/** What a trade's row loads: its option's contract, but its ticker once the option has expired. */
export function journalTarget(trade: JournalTrade, now: Date): RowTarget | null {
  const expired = trade.expiry !== null && trade.expiry.slice(0, 8) < dateET(now).replaceAll('-', '')
  if ((expired || trade.expired) && trade.underlying !== null) return { kind: 'ticker', symbol: trade.underlying }
  return tradeTarget({ ...trade, id: trade.con_id })
}

const MINUS = '−'

/** Signed, with two decimals and its unit; `--` with none. */
export function formatSigned(value: number | null, unit: string): string {
  if (value === null) return '--'
  const rounded = Math.round(value * 100) / 100
  return `${rounded < 0 ? MINUS : '+'}${Math.abs(rounded).toFixed(2)}${unit}`
}

/** `+1.25R`, `−0.40R`; `--` with none. */
export const formatR = (r: number | null): string => formatSigned(r, 'R')

/** `+1.25%`, `−0.40%`; `--` with none. */
export const formatPercent = (percent: number | null): string => formatSigned(percent, '%')

export const formatRate = (rate: number | null): string => (rate === null ? '--' : `${Math.round(rate * 100)}%`)
