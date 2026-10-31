import { useEffect, useRef, useState } from 'react'
import type { Interval } from './interval.ts'
import type { LiveMessage, Market, ServerMessage } from './types.ts'

// The connection states the indicator shows (docs/SPEC.md §8.4)
export type ConnectionStatus = 'active' | 'ib-disconnected' | 'no-backend'

// The indicator's state, and whether it's regular trading hours: null while
// the backend hasn't said (or /ws is closed)
export type BackendState = { status: ConnectionStatus; market: Market | null }

// What the client watches: a ticker at a candle interval
export type Subscription = { symbol: string; interval: Interval }

// Milliseconds between attempts to reopen /ws: doubling from the first, capped
const FIRST_RETRY_MS = 1000
const MAX_RETRY_MS = 30_000

function wsUrl(): string {
  const scheme = location.protocol === 'https:' ? 'wss' : 'ws'
  return `${scheme}://${location.host}/ws`
}

// What's been heard of the backend: its status (null before it first
// answers), and whether it just came back able to serve what it couldn't
export type Heard = { heard: ConnectionStatus | null; comesBack: boolean }

/**
 * What's heard of the backend as the socket's status goes from heard to
 * status. The socket's no-backend before the backend first answers isn't
 * heard. It comes back when IB is back, or the backend; not on its first
 * answer, while the page's first load is under way, unless that load failed.
 */
export function hear(
  heard: ConnectionStatus | null,
  status: ConnectionStatus,
  failed: boolean,
): Heard {
  if (heard === null && status === 'no-backend') return { heard, comesBack: false }
  const comesBack = status === 'active' && heard !== 'active' && (heard !== null || failed)
  return { heard: status, comesBack }
}

// The subscribe message: the whole list of what the page watches, which
// replaces whatever it watched before
export function subscribeMessage(subscriptions: Subscription[]): string {
  return JSON.stringify({ type: 'subscribe', subscriptions })
}

function subscribe(socket: WebSocket, subscription: Subscription | null) {
  if (subscription) {
    socket.send(subscribeMessage([subscription]))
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
