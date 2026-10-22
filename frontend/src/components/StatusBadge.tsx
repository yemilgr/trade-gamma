import type { ConnectionStatus } from '../ws.ts'

const LABELS: Record<ConnectionStatus, string> = {
  active: 'Activo',
  'ib-disconnected': 'IB desconectado',
  'no-backend': 'Sin backend',
}

export function StatusBadge({ status }: { status: ConnectionStatus }) {
  return (
    <span className={`status-badge status-${status}`} role="status">
      <span className="status-dot" aria-hidden="true" />
      {LABELS[status]}
    </span>
  )
}
