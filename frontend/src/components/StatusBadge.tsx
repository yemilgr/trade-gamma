import { RECONNECT } from '../shortcut.ts'
import type { ConnectionStatus } from '../ws.ts'

const LABELS: Record<ConnectionStatus, string> = {
  active: 'IB connected',
  'ib-disconnected': 'IB disconnected',
  'no-backend': 'No backend',
}

// Where trying IB again stands: nothing asked, waiting for the backend's
// attempt, or it ended with IB still down
export type ReconnectState = 'idle' | 'trying' | 'failed'

type Props = {
  status: ConnectionStatus
  reconnecting: ReconnectState
  onReconnect: () => void
}

export function StatusBadge({ status, reconnecting, onReconnect }: Props) {
  return (
    <>
      <span className={`status-badge status-${status}`} role="status">
        <span className="status-dot" aria-hidden="true" />
        {LABELS[status]}
      </span>
      {status === 'ib-disconnected' && (
        <button
          type="button"
          className="reconnect-button"
          title={`Reconnect to IB · ${RECONNECT.hint}`}
          aria-keyshortcuts={RECONNECT.keys}
          disabled={reconnecting === 'trying'}
          onClick={onReconnect}
        >
          {reconnecting === 'trying' ? 'Reconnecting…' : 'Reconnect'}
        </button>
      )}
      <span className="reconnect-note" role="status" aria-live="polite">
        {status === 'ib-disconnected' && reconnecting === 'failed' ? 'IB still unreachable' : ''}
      </span>
    </>
  )
}
