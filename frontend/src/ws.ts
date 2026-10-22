import { useEffect, useState } from 'react'
import type { ServerMessage } from './types.ts'

// The connection states the indicator shows (docs/SPEC.md §8.4)
export type ConnectionStatus = 'active' | 'ib-disconnected' | 'no-backend'

function wsUrl(): string {
  const scheme = location.protocol === 'https:' ? 'wss' : 'ws'
  return `${scheme}://${location.host}/ws`
}

/** IB's status as the backend reports it over /ws, or no-backend while /ws is closed. */
export function useConnectionStatus(): ConnectionStatus {
  const [status, setStatus] = useState<ConnectionStatus>('no-backend')

  useEffect(() => {
    const socket = new WebSocket(wsUrl())
    socket.onmessage = (event) => {
      const message = JSON.parse(event.data) as ServerMessage
      if (message.type === 'status') {
        setStatus(message.ib === 'connected' ? 'active' : 'ib-disconnected')
      }
    }
    socket.onclose = () => setStatus('no-backend')
    return () => {
      // A socket closed here must not report on the one that replaces it
      socket.onmessage = null
      socket.onclose = null
      socket.close()
    }
  }, [])

  return status
}
