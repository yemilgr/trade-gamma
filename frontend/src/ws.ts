import { useEffect, useRef, useState } from 'react'
import type { Interval, LiveMessage, Market, ServerMessage } from './types.ts'

// The connection states the indicator shows (docs/SPEC.md §8.4)
export type ConnectionStatus = 'active' | 'ib-disconnected' | 'no-backend'

// The indicator's state, and whether it's regular trading hours: null while
// the backend hasn't said (or /ws is closed)
export type BackendState = { status: ConnectionStatus; market: Market | null }

// What the client watches: one ticker at one candle interval
export type Subscription = { symbol: string; interval: Interval }

// Milliseconds between attempts to reopen /ws: doubling from the first, capped
const FIRST_RETRY_MS = 1000
const MAX_RETRY_MS = 30_000

function wsUrl(): string {
  const scheme = location.protocol === 'https:' ? 'wss' : 'ws'
  return `${scheme}://${location.host}/ws`
}

/**
 * Whether the backend can now serve what it couldn't, as the status goes
 * from heard (null before the backend first answers) to status: IB is back,
 * or the backend. Not the backend's first answer, while the page's first
 * load is under way, unless that load failed.
 */
export function comesBack(
  heard: ConnectionStatus | null,
  status: ConnectionStatus,
  failed: boolean,
): boolean {
  if (status !== 'active' || heard === 'active') return false
  return heard !== null || failed
}

function subscribe(socket: WebSocket, subscription: Subscription | null) {
  if (subscription) {
    socket.send(JSON.stringify({ type: 'subscribe', ...subscription }))
  }
}

/**
 * The /ws connection: subscribes to the ticker and interval given, each time
 * they change, and hands their spot, candle and profile messages to onLive. Returns
 * IB's status and the market's as the backend reports them, or no-backend
 * while /ws is closed, which is reopened with growing waits, subscribing
 * again once it is.
 */
export function useBackendSocket(
  subscription: Subscription | null,
  onLive: (message: LiveMessage) => void,
): BackendState {
  const [status, setStatus] = useState<ConnectionStatus>('no-backend')
  const [market, setMarket] = useState<Market | null>(null)
  const socketRef = useRef<WebSocket | null>(null)
  const subscriptionRef = useRef<Subscription | null>(null)
  const onLiveRef = useRef(onLive)

  useEffect(() => {
    onLiveRef.current = onLive
  })

  useEffect(() => {
    let socket: WebSocket | null = null
    let retry: number | undefined
    let wait = FIRST_RETRY_MS

    const connect = () => {
      const opened = new WebSocket(wsUrl())
      socket = opened
      socketRef.current = opened
      opened.onopen = () => subscribe(opened, subscriptionRef.current)
      opened.onmessage = (event) => {
        const message = JSON.parse(event.data) as ServerMessage
        if (message.type === 'status') {
          // The backend answered: the next outage starts over
          wait = FIRST_RETRY_MS
          setStatus(message.ib === 'connected' ? 'active' : 'ib-disconnected')
          setMarket(message.market)
        } else {
          onLiveRef.current(message)
        }
      }
      opened.onclose = () => {
        socketRef.current = null
        setStatus('no-backend')
        setMarket(null)
        retry = window.setTimeout(connect, wait)
        wait = Math.min(wait * 2, MAX_RETRY_MS)
      }
    }

    connect()
    return () => {
      // A socket closed here must not report on the one that replaces it
      window.clearTimeout(retry)
      if (socket) {
        socket.onopen = null
        socket.onmessage = null
        socket.onclose = null
        socket.close()
      }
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

  return { status, market }
}
