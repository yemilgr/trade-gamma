import { useEffect, useState } from 'react'
import { fetchMarketHours } from '../api.ts'
import { clockLabel, nextChangeNote, sessionAt, type Hours, type Session } from '../marketStatus.ts'
import { dateET } from '../time.ts'

const LABELS: Record<Session, string> = {
  pre: 'Pre-market',
  open: 'Open',
  post: 'Post-market',
  closed: 'Closed',
}

type Props = {
  // Whether the backend is up and IB connected, when the hours can be asked
  connected: boolean
  // Told the session at first and each time it changes
  onSession: (session: Session) => void
}

/**
 * The US market's session and the time in ET (top bar). The sessions are IB's SPY hours,
 * asked of the backend when it's connected and again each ET date; with none, the fixed ones.
 */
export function MarketStatus({ connected, onSession }: Props) {
  const [now, setNow] = useState(() => new Date())
  const [hours, setHours] = useState<{ hours: Hours; date: string } | null>(null)
  const today = dateET(now)

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    if (!connected) return
    let current = true
    fetchMarketHours().then(
      (answer) => current && setHours({ hours: answer, date: today }),
      // Not answered: the fixed hours until the next try (next ET date or reconnection)
      () => current && setHours(null),
    )
    return () => {
      current = false
    }
  }, [connected, today])

  // Hours of an earlier date don't say what today is
  const known = hours?.date === today ? hours.hours : null
  const session = sessionAt(now, known)
  const note = nextChangeNote(now, known)

  useEffect(() => onSession(session), [session, onSession])

  return (
    <span className={`market-status market-${session}`} role="status" title={`${clockLabel(now)}${note && ` · ${note}`}`}>
      <span className="status-dot" aria-hidden="true" />
      <span className="market-session">{LABELS[session]}</span>
      <span className="market-clock">{clockLabel(now)}</span>
    </span>
  )
}
