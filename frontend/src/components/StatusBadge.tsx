import type { ConnectionStatus } from '../ws.ts'

const LABELS: Record<ConnectionStatus, string> = {
  active: 'Active',
  'ib-disconnected': 'IB disconnected',
  'no-backend': 'No backend',
}

export function StatusBadge({ status }: { status: ConnectionStatus }) {
  return (
    <span className={`status-badge status-${status}`} role="status">
      <span className="status-dot" aria-hidden="true" />
      {LABELS[status]}
    </span>
  )
}
