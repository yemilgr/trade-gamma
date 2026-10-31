import { useCallback, useRef, useState } from 'react'
import { isWeekend, monthLabelOf, sessionLabelOf, stepSession } from '../time.ts'
import { CalendarGlyph } from './icons.tsx'
import { useDismiss } from './useDismiss.ts'

const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S']

type Props = {
  // The latest session to have opened: none after it can be chosen
  latest: string
  // The session shown
  session: string
  // The sessions with GEX recordings, marked on the calendar
  recorded: string[]
  onSession: (session: string) => void
}

// A month's first date, 2026-10-01, stepped by months
function stepMonth(month: string, step: number): string {
  const day = new Date(`${month}T12:00:00Z`)
  day.setUTCMonth(day.getUTCMonth() + step)
  return day.toISOString().slice(0, 10)
}

// The month's dates, from Monday's column: null for the days before the 1st
function monthGrid(month: string): (string | null)[] {
  const first = new Date(`${month}T12:00:00Z`)
  const blanks = (first.getUTCDay() + 6) % 7
  const length = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate()
  const prefix = month.slice(0, 8)
  return [
    ...Array<null>(blanks).fill(null),
    ...Array.from({ length }, (_, i) => `${prefix}${String(i + 1).padStart(2, '0')}`),
  ]
}

/** The session shown, a step back or forward a weekday at a time, or any weekday up to the latest on a calendar. */
export function SessionPicker({ latest, session, recorded, onSession }: Props) {
  const [month, setMonth] = useState<string | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const open = month !== null

  // Closed by a click elsewhere or Escape
  useDismiss(open, root, useCallback(() => setMonth(null), []))

  const choose = (chosen: string) => {
    setMonth(null)
    if (chosen !== session) onSession(chosen)
  }
  const latestMonth = `${latest.slice(0, 8)}01`

  return (
    <div className="field session-picker" ref={root}>
      <div className="session-picker-row">
        <button
          type="button"
          className="session-picker-step"
          aria-label="previous session"
          title="Previous session"
          onClick={() => choose(stepSession(session, -1))}
        >
          ‹
        </button>
        <button
          type="button"
          id="session"
          className="session-picker-day"
          title="Session"
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => setMonth(open ? null : `${session.slice(0, 8)}01`)}
        >
          <span className="field-icon">
            <CalendarGlyph />
          </span>
          <span className="visually-hidden">session </span>
          {sessionLabelOf(session)}
          {session === latest && <span className="session-picker-latest">latest</span>}
        </button>
        <button
          type="button"
          className="session-picker-step"
          aria-label="next session"
          title="Next session"
          disabled={session >= latest}
          onClick={() => choose(stepSession(session, 1))}
        >
          ›
        </button>
      </div>
      {month !== null && (
        <div className="session-calendar" role="dialog" aria-label="Choose session">
          <div className="session-calendar-head">
            <button
              type="button"
              aria-label="previous month"
              onClick={() => setMonth(stepMonth(month, -1))}
            >
              ‹
            </button>
            <span>{monthLabelOf(month)}</span>
            <button
              type="button"
              aria-label="next month"
              disabled={month >= latestMonth}
              onClick={() => setMonth(stepMonth(month, 1))}
            >
              ›
            </button>
          </div>
          <div className="session-calendar-grid">
            {WEEKDAYS.map((weekday, index) => (
              <span key={index} className="session-calendar-weekday">
                {weekday}
              </span>
            ))}
            {monthGrid(month).map((day, index) =>
              day === null ? (
                <span key={`blank-${index}`} />
              ) : (
                <button
                  type="button"
                  key={day}
                  className={recorded.includes(day) ? 'recorded' : undefined}
                  aria-pressed={day === session}
                  disabled={isWeekend(day) || day > latest}
                  title={recorded.includes(day) ? 'With recorded GEX' : undefined}
                  onClick={() => choose(day)}
                >
                  {Number(day.slice(8))}
                </button>
              ),
            )}
          </div>
          <div className="session-calendar-foot">
            <span>
              <span className="session-calendar-dot" /> with recorded GEX
            </span>
            {session !== latest && (
              <button type="button" onClick={() => choose(latest)}>
                latest
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
