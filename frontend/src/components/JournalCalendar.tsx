import type { CSSProperties } from 'react'
import { formatPnlParts, pnlTone } from '../account.ts'
import { dayNote, tradesText, type JournalDay, type JournalMonth, type JournalWeek } from '../journalCalendar.ts'
import { monthLabelOf, sessionLabelOf, stepMonth } from '../time.ts'
import { formatR } from '../tradeJournal.ts'

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

const money = (amount: number | null) => formatPnlParts(amount, null).amount

type Props = {
  // Its first date
  month: string
  calendar: JournalMonth
  // The first and last months there are
  first: string
  last: string
  today: string
  // The day the rest of the dialog is of; null for the whole month
  selected: string | null
  onMonth: (month: string) => void
  onSelect: (date: string | null) => void
}

/** The journal's month (spec 78): what each day and week made. A day clicked is selected, or no longer. */
export function JournalCalendar({ month, calendar, first, last, today, selected, onMonth, onSelect }: Props) {
  return (
    <div className="journal-calendar">
      <div className="journal-month">
        <MonthButton label="Previous month" off={month <= first} onClick={() => onMonth(stepMonth(month, -1))}>
          ‹
        </MonthButton>
        <strong aria-live="polite">{monthLabelOf(month)}</strong>
        <MonthButton label="Next month" off={month >= last} onClick={() => onMonth(stepMonth(month, 1))}>
          ›
        </MonthButton>
        <MonthButton off={month === last} onClick={() => onMonth(last)}>
          Today
        </MonthButton>
      </div>
      <table aria-label={`Net P&L by day, ${monthLabelOf(month)}`}>
        <thead>
          <tr>
            {WEEKDAYS.slice(0, calendar.weekends ? 7 : 5).map((name) => (
              <th key={name} scope="col">
                {name}
              </th>
            ))}
            <th scope="col">Week</th>
          </tr>
        </thead>
        <tbody>
          {calendar.weeks.map((week, n) => (
            <tr key={n}>
              {week.days.map((day, column) => (
                <td key={column}>
                  {day && (
                    <Day
                      day={day}
                      today={day.date === today}
                      selected={day.date === selected}
                      onClick={() => onSelect(day.date === selected ? null : day.date)}
                    />
                  )}
                </td>
              ))}
              <WeekTotal week={week} />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// Never `disabled`: the focus would leave the dialog, and Escape with it
function MonthButton({
  label,
  off,
  onClick,
  children,
}: {
  label?: string
  off: boolean
  onClick: () => void
  children: string
}) {
  return (
    <button type="button" aria-label={label} title={label} aria-disabled={off} onClick={() => !off && onClick()}>
      {children}
    </button>
  )
}

function Day({
  day,
  today,
  selected,
  onClick,
}: {
  day: JournalDay
  today: boolean
  selected: boolean
  onClick: () => void
}) {
  const { date, trades, figures, leftOut, strength } = day
  const number = (
    <span className="journal-day-number" aria-current={today ? 'date' : undefined}>
      {Number(date.slice(8))}
    </span>
  )
  if (trades.length === 0) return <div className="journal-day">{number}</div>

  const amount = money(figures.trades ? figures.pnl : null)
  const count = figures.trades ? tradesText(figures.trades) : null
  const r = figures.totalR === null ? null : formatR(figures.totalR)
  const tone = strength > 0 ? 'positive' : strength < 0 ? 'negative' : 'neutral'
  return (
    <button
      type="button"
      className={`journal-day journal-day-${tone}`}
      style={{ '--tint': `${Math.round(8 + 37 * Math.abs(strength))}%` } as CSSProperties}
      aria-pressed={selected}
      aria-label={[sessionLabelOf(date), amount, count, r].filter((part) => part !== null).join(', ')}
      title={dayNote(day) ?? undefined}
      onClick={onClick}
    >
      <span className="journal-day-head">
        {number}
        {leftOut > 0 && <span className="journal-day-mark">!</span>}
      </span>
      <span className="journal-day-pnl">{amount}</span>
      <span className="journal-day-detail">
        <span>{count}</span>
        <span>{r}</span>
      </span>
    </button>
  )
}

function WeekTotal({ week: { figures } }: { week: JournalWeek }) {
  return (
    <td className="journal-week">
      {figures.trades > 0 && (
        <>
          <span className={`journal-day-pnl account-pnl-${pnlTone(figures.pnl)}`}>{money(figures.pnl)}</span>
          <span className="journal-day-detail">{tradesText(figures.trades)}</span>
        </>
      )}
    </td>
  )
}
