import type { ConnectionStatus } from '../ws.ts'
import { StatusBadge } from './StatusBadge.tsx'

export function TopBar({ status }: { status: ConnectionStatus }) {
  return (
    <header className="top-bar">
      <div className="top-bar-end">
        <StatusBadge status={status} />
      </div>
    </header>
  )
}
