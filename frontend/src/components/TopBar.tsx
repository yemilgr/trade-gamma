import { useState } from 'react'
import type { Interval } from '../types.ts'
import type { ConnectionStatus } from '../ws.ts'
import { StatusBadge } from './StatusBadge.tsx'

const INTERVALS: Interval[] = ['1m', '5m', '15m']

type Props = {
  // The ticker the input starts with
  defaultSymbol: string
  interval: Interval
  error: string | null
  status: ConnectionStatus
  onSymbol: (symbol: string) => void
  onInterval: (interval: Interval) => void
}

export function TopBar({ defaultSymbol, interval, error, status, onSymbol, onInterval }: Props) {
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
      {error && (
        <span className="top-bar-error" role="alert">
          {error}
        </span>
      )}
      <div className="top-bar-end">
        <StatusBadge status={status} />
      </div>
    </header>
  )
}
