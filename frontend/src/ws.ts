import { useEffect, useRef, useState } from 'react'
import type { Interval, LiveMessage, ServerMessage } from './types.ts'

// The connection states the indicator shows (docs/SPEC.md §8.4)
export type ConnectionStatus = 'active' | 'ib-disconnected' | 'no-backend'

// What the client watches: one ticker at one candle interval
export type Subscription = { symbol: string; interval: Interval }

function wsUrl(): string {
  const scheme = location.protocol === 'https:' ? 'wss' : 'ws'
  return `${scheme}://${location.host}/ws`
}

function subscribe(socket: WebSocket, subscription: Subscription | null) {
  if (subscription) {
    socket.send(JSON.stringify({ type: 'subscribe', ...subscription }))
  }
}

/**
 * The /ws connection: subscribes to the ticker and interval given, each time
 * they change, and hands their spot, candle and profile messages to onLive. Returns
 * IB's status as the backend reports it, or no-backend while /ws is closed.
 */
export function useBackendSocket(
  subscription: Subscription | null,
  onLive: (message: LiveMessage) => void,
): ConnectionStatus {
  const [status, setStatus] = useState<ConnectionStatus>('no-backend')
  const socketRef = useRef<WebSocket | null>(null)
  const subscriptionRef = useRef<Subscription | null>(null)
  const onLiveRef = useRef(onLive)

  useEffect(() => {
    onLiveRef.current = onLive
  })

  useEffect(() => {
    const socket = new WebSocket(wsUrl())
    socketRef.current = socket
    socket.onopen = () => subscribe(socket, subscriptionRef.current)
    socket.onmessage = (event) => {
      const message = JSON.parse(event.data) as ServerMessage
      if (message.type === 'status') {
        setStatus(message.ib === 'connected' ? 'active' : 'ib-disconnected')
      } else {
        onLiveRef.current(message)
      }
    }
    socket.onclose = () => setStatus('no-backend')
    return () => {
      // A socket closed here must not report on the one that replaces it
      socket.onopen = null
      socket.onmessage = null
      socket.onclose = null
      socket.close()
      socketRef.current = null
    }
  }, [])

  const symbol = subscription?.symbol
  const interval = subscription?.interval
  useEffect(() => {
    subscriptionRef.current = symbol && interval ? { symbol, interval } : null
    const socket = socketRef.current
    // Not open yet: onopen subscribes
    if (socket?.readyState === WebSocket.OPEN) {
      subscribe(socket, subscriptionRef.current)
    }
  }, [symbol, interval])

  return status
}
