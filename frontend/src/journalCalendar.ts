// The trading journal's calendar (spec 78): a month's days with the figures of
// the trades closed on each, and its weeks' totals; and the view last used.
// Pure but for loadJournalView and saveJournalView.

import { pnlTone } from './account.ts'
import { prefs } from './prefs.ts'
import { dateET, isWeekend, monthGrid } from './time.ts'
import { closeDate, figuresOf, type Figures, type JournalTrade } from './tradeJournal.ts'

export const JOURNAL_VIEWS = { list: 'List', calendar: 'Calendar' } as const
export type JournalView = keyof typeof JOURNAL_VIEWS

// The kept state's key (ADR 0013)
const KEY = 'journal'

/** The view last used; the list with none kept. */
export function loadJournalView(): JournalView {
  const kept = prefs.get(KEY)
  const { view } = (kept && typeof kept === 'object' ? kept : {}) as Record<string, unknown>
  return view === 'calendar' ? 'calendar' : 'list'
}

export function saveJournalView(view: JournalView): void {
  prefs.set(KEY, { version: 1, view })
}

export type JournalDay = {
  // 2026-12-28, ET
  date: string
  // Those closed on it, the ones in no figure too, the last closed first
  trades: JournalTrade[]
  figures: Figures
  // How many of them are in no figure
  leftOut: number
  // Its P&L beside the largest of the month's days, -1 to 1
  strength: number
}

export type JournalWeek = {
  // From Monday; null for a day of another month
  days: (JournalDay | null)[]
  // Of the month's days alone, so the weeks add up to the month
  figures: Figures
}

export type JournalMonth = {
  // Whether Saturday and Sunday have columns: something was closed on one
  weekends: boolean
  weeks: JournalWeek[]
  // The whole month's, the last closed first
  trades: JournalTrade[]
}

/** The first date of a date's month. */
export const monthOf = (date: string): string => `${date.slice(0, 7)}-01`

/** The first and last month to show: from the first close to now's. */
export function monthRange(trades: readonly JournalTrade[], now: Date): { first: string; last: string } {
  const last = monthOf(dateET(now))
  const first = trades.reduce((least, trade) => {
    const date = closeDate(trade)
    return date !== null && date < least ? date : least
  }, last)
  return { first: monthOf(first), last }
}

/** A month (by its first date) of the trades given. */
export function journalMonth(trades: readonly JournalTrade[], month: string): JournalMonth {
  const byDate = new Map<string, JournalTrade[]>()
  const closed: JournalTrade[] = []
  for (const trade of [...trades].sort((a, b) => (b.closed ?? 0) - (a.closed ?? 0) || b.opened - a.opened)) {
    const date = closeDate(trade)
    if (date === null || monthOf(date) !== month) continue
    closed.push(trade)
    byDate.set(date, [...(byDate.get(date) ?? []), trade])
  }

  const days = monthGrid(month).map((date) => {
    if (date === null) return null
    const ofDay = byDate.get(date) ?? []
    const figures = figuresOf(ofDay)
    return { date, trades: ofDay, figures, leftOut: ofDay.length - figures.trades, strength: 0 }
  })
  const largest = Math.max(...days.map((day) => Math.abs(day?.figures.pnl ?? 0)))
  for (const day of days) {
    if (day && pnlTone(day.figures.pnl) !== 'neutral') day.strength = day.figures.pnl / largest
  }

  const weekends = [...byDate.keys()].some(isWeekend)
  const weeks: JournalWeek[] = []
  for (let start = 0; start < days.length; start += 7) {
    const week = Array.from({ length: weekends ? 7 : 5 }, (_, n) => days[start + n] ?? null)
    // A month that starts or ends on a weekend, with no columns for it
    if (week.every((day) => day === null)) continue
    weeks.push({ days: week, figures: figuresOf(week.flatMap((day) => day?.trades ?? [])) })
  }
  return { weekends, weeks, trades: closed }
}

/** `1 trade is not in the figures`; null with none left out. */
export const leftOutText = (count: number): string | null =>
  count === 0 ? null : `${count} ${count === 1 ? 'trade is' : 'trades are'} not in the figures`

export const tradesText = (count: number): string => `${count} ${count === 1 ? 'trade' : 'trades'}`

/** What a day's tooltip adds to its cell; null with nothing to add. */
export function dayNote({ figures, leftOut }: Pick<JournalDay, 'figures' | 'leftOut'>): string | null {
  const notes = [
    figures.withR > 0 ? `${figures.withR} of ${figures.trades} with a stop` : null,
    leftOutText(leftOut),
  ].filter((note) => note !== null)
  return notes.length ? notes.join('\n') : null
}
