import { useState } from 'react'
import type { Interval, Metric } from '../types.ts'
import type { ConnectionStatus } from '../ws.ts'
import { StatusBadge } from './StatusBadge.tsx'

const INTERVALS: Interval[] = ['1m', '5m', '15m']

const METRICS: Metric[] = ['VOL', 'OI']

type Props = {
  // The ticker the input starts with
  defaultSymbol: string
  // The past sessions with recordings, newest first; today's is always there
  sessions: string[]
  // The session shown: a date, or '' for today's
  session: string
  // The quarter hours to choose from besides "último"
  profileLabels: string[]
  // The profile shown: a quarter hour, or '' for "último"
  profileLabel: string
  interval: Interval
  metric: Metric
  // Whether the major levels and the zero gamma are on the chart
  levelsShown: boolean
  error: string | null
  // What's being loaded while it is, else what to know about the profile shown
  notice: string | null
  status: ConnectionStatus
  onSymbol: (symbol: string) => void
  onSession: (session: string) => void
  onProfile: (label: string) => void
  onInterval: (interval: Interval) => void
  onMetric: (metric: Metric) => void
  onLevelsShown: (shown: boolean) => void
}

export function TopBar({
  defaultSymbol,
  sessions,
  session,
  profileLabels,
  profileLabel,
  interval,
  metric,
  levelsShown,
  error,
  notice,
  status,
  onSymbol,
  onSession,
  onProfile,
  onInterval,
  onMetric,
  onLevelsShown,
}: Props) {
  const [draft, setDraft] = useState(defaultSymbol)

  return (
    <header className="top-bar">
      <form
        className="field"
        onSubmit={(event) => {
          event.preventDefault()
          const typed = draft.trim().toUpperCase()
          if (typed) onSymbol(typed)
        }}
      >
        <label htmlFor="ticker">ticker</label>
        <input
          id="ticker"
          value={draft}
          onChange={(event) => setDraft(event.target.value.toUpperCase())}
          autoComplete="off"
          spellCheck={false}
        />
      </form>
      <div className="field">
        <label htmlFor="session">sesión</label>
        <select
          id="session"
          value={session}
          onChange={(event) => onSession(event.target.value)}
        >
          <option value="">hoy</option>
          {sessions.map((date) => (
            <option key={date}>{date}</option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="profile">perfil</label>
        <select
          id="profile"
          value={profileLabel}
          onChange={(event) => onProfile(event.target.value)}
        >
          <option value="">último</option>
          {profileLabels.map((label) => (
            <option key={label}>{label}</option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="interval">velas</label>
        <select
          id="interval"
          value={interval}
          onChange={(event) => onInterval(event.target.value as Interval)}
        >
          {INTERVALS.map((option) => (
            <option key={option}>{option}</option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="metric">barras</label>
        <select
          id="metric"
          value={metric}
          onChange={(event) => onMetric(event.target.value as Metric)}
        >
          {METRICS.map((option) => (
            <option key={option}>{option}</option>
          ))}
        </select>
      </div>
      <button
        type="button"
        className="toggle"
        aria-pressed={levelsShown}
        title="Niveles mayores y zero gamma"
        onClick={() => onLevelsShown(!levelsShown)}
      >
        líneas
      </button>
      {error ? (
        <span className="top-bar-error" role="alert" title={error}>
          {error}
        </span>
      ) : (
        notice && <span className="top-bar-notice">{notice}</span>
      )}
      <div className="top-bar-end">
        <StatusBadge status={status} />
      </div>
    </header>
  )
}
