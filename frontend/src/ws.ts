import { useEffect, useRef, useState } from 'react'
import type { FillMarkMessage } from './fillMarks.ts'
import type { TradingJournalMessage } from './tradeJournal.ts'
import type { EntryCancelledMessage, OrderDelayedMessage, OrderRejectedMessage } from './orderNotices.ts'
import type { Interval } from './interval.ts'
import { watchMessage } from './quotes.ts'
import { watchLogsMessage, type LogsMessage } from './logs.ts'
import { fetchFrontendVersion } from './api.ts'
import { VersionWatch } from './frontendVersion.ts'
import { CLIENT_ID, prefs } from './prefs.ts'
import { WATCH_LOADED_MESSAGE, type LoadedMessage } from './loaded.ts'
import type {
  AccountMessage,
  LiveMessage,
  Market,
  ServerMessage,
  SettingsMessage,
  WatchlistMessage,
  ChainQuotesMessage,
  EntryQuoteMessage,
  ContractSpotMessage,
  InternalsMessage,
  TrailNoticeMessage,
  TrailsMessage,
  BrakeMessage,
  BrakeNoticeMessage,
} from './types.ts'

// The connection states the indicator shows (docs/SPEC.md §8.4)
export type ConnectionStatus = 'active' | 'ib-disconnected' | 'no-backend'

// The indicator's state, and whether it's regular trading hours: null while
// the backend hasn't said (or /ws is closed)
// `outdated`: the frontend's code changed since this page loaded it
export type BackendState = { status: ConnectionStatus; market: Market | null; outdated: boolean }

// What the client watches: a ticker at a candle interval
export type Subscription = { symbol: string; interval: Interval }

// Milliseconds between attempts to reopen /ws: doubling from the first, capped
const FIRST_RETRY_MS = 1000
const MAX_RETRY_MS = 30_000

function wsUrl(): string {
  const scheme = location.protocol === 'https:' ? 'wss' : 'ws'
  return `${scheme}://${location.host}/ws?client_id=${encodeURIComponent(CLIENT_ID)}`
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

// Asks to be sent the account: once per connection, on open
export const WATCH_ACCOUNT_MESSAGE = JSON.stringify({ type: 'watch_account' })

// The subscribe message: the whole list of what the page watches, which
// replaces whatever it watched before
export function subscribeMessage(subscriptions: WatchSubscription[]): string {
  return JSON.stringify({ type: 'subscribe', subscriptions })
}

/** An option contract's live price (spec 31), by IB's contract id: no interval, no candle stream. */
export type ContractSubscription = { con_id: number }

/** What the socket watches: a ticker at an interval, or a contract's price. */
export type WatchSubscription = Subscription | ContractSubscription

/** What tells a ticker at an interval, or a contract, apart from another. */
export function subscriptionKey(subscription: WatchSubscription): string {
  if ('con_id' in subscription) return `contract ${subscription.con_id}`
  return `${subscription.symbol} ${subscription.interval}`
}

/** Each of subscriptions once, in their order. */
export function distinctSubscriptions(subscriptions: WatchSubscription[]): WatchSubscription[] {
  const seen = new Set<string>()
  return subscriptions.filter((subscription) => {
    const key = subscriptionKey(subscription)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/** The instrument the Open dialog quotes: a stock by its symbol, an option by its contract. */
export type EntryWatch = { symbol: string; con_id: number | null }

/** What tells the backend to quote an instrument (or, with none, to stop). */
export function entryWatchMessage(watch: EntryWatch | null): string {
  return JSON.stringify(
    watch
      ? { type: 'watch_entry_quote', symbol: watch.symbol, con_id: watch.con_id }
      : { type: 'unwatch_entry_quote' },
  )
}

/** The chain the Open dialog lists: an underlying and the contracts of its options. */
export type ChainWatch = { symbol: string; con_ids: number[] }

/** What tells the backend to stream a chain's quotes (or, with none, to stop). */
export function chainWatchMessage(watch: ChainWatch | null): string {
  return JSON.stringify(
    watch
      ? { type: 'watch_chain_quotes', symbol: watch.symbol, con_ids: watch.con_ids }
      : { type: 'unwatch_chain_quotes' },
  )
}

/** What tells the backend to stream the market internals (spec 65), or to stop. */
export function watchInternalsMessage(on: boolean): string {
  return JSON.stringify({ type: on ? 'watch_internals' : 'unwatch_internals' })
}

/** The same for the same subscriptions, whatever their order or repeats. */
export function subscriptionsKey(subscriptions: WatchSubscription[]): string {
  return JSON.stringify(distinctSubscriptions(subscriptions).map(subscriptionKey).sort())
}

/**
 * The /ws connection: subscribes to the tickers and intervals given, the
 * charts', each time they change (not their order), and hands their spot,
 * candle, profile, trades, book, liquidity and account messages to onLive,
 * which deals them out. Returns IB's status and the market's as the backend
 * reports them, or no-backend while /ws is closed, which is reopened with
 * growing waits, subscribing again once it is. While watchlist is true the
 * backend is asked for the watchlist's quotes (spec 23), and to stop when
 * it turns false; the same with internals, the market's (spec 65).
 */
export function useBackendSocket(
  subscriptions: WatchSubscription[],
  onLive: (
    message:
      | LiveMessage
      | AccountMessage
      | WatchlistMessage
      | EntryQuoteMessage
      | ChainQuotesMessage
      | ContractSpotMessage
      | SettingsMessage
      | LoadedMessage
      | OrderRejectedMessage
      | OrderDelayedMessage
      | EntryCancelledMessage
      | FillMarkMessage
      | TradingJournalMessage
      | LogsMessage
      | InternalsMessage
      | TrailNoticeMessage
      | TrailsMessage
      | BrakeMessage
      | BrakeNoticeMessage,
  ) => void,
  watchlist = false,
  entryWatch: EntryWatch | null = null,
  chainWatch: ChainWatch | null = null,
  logs = false,
  internals = false,
): BackendState {
  const [status, setStatus] = useState<ConnectionStatus>('no-backend')
  const [market, setMarket] = useState<Market | null>(null)
  const [outdated, setOutdated] = useState(false)
  const [versions] = useState(() => new VersionWatch())
  const socketRef = useRef<WebSocket | null>(null)
  const subscriptionsRef = useRef<WatchSubscription[]>([])
  const onLiveRef = useRef(onLive)
  const watchlistRef = useRef(watchlist)
  const logsRef = useRef(logs)
  const internalsRef = useRef(internals)
  const entryWatchRef = useRef(entryWatch)
  const chainWatchRef = useRef(chainWatch)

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
      opened.onopen = () => {
        // What the other pages kept while this one wasn't listening, and what
        // waits here; neither from a page of older code, which reloads
        void fetchFrontendVersion()
          .then(({ version }) => version, () => undefined)
          .then((version) => {
            if (versions.outdated(version)) setOutdated(true)
            else void prefs.refresh()
          })
        opened.send(WATCH_ACCOUNT_MESSAGE)
        opened.send(WATCH_LOADED_MESSAGE)
        if (watchlistRef.current) opened.send(watchMessage(true))
        if (logsRef.current) opened.send(watchLogsMessage(true))
        if (internalsRef.current) opened.send(watchInternalsMessage(true))
        if (entryWatchRef.current) opened.send(entryWatchMessage(entryWatchRef.current))
        if (chainWatchRef.current) opened.send(chainWatchMessage(chainWatchRef.current))
        opened.send(subscribeMessage(subscriptionsRef.current))
      }
      opened.onmessage = (event) => {
        const message = JSON.parse(event.data) as ServerMessage
        if (message.type === 'status') {
          // The backend answered: the next outage starts over
          wait = FIRST_RETRY_MS
          setStatus(message.ib === 'connected' ? 'active' : 'ib-disconnected')
          setMarket(message.market)
        } else if (message.type === 'kept_state') {
          if (versions.outdated(message.frontend)) setOutdated(true)
          else prefs.hear(message.key, message.value)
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
  }, [versions])

  // Opening or closing the sidebar; onopen asks when the socket isn't open yet
  useEffect(() => {
    watchlistRef.current = watchlist
    const socket = socketRef.current
    if (socket?.readyState === WebSocket.OPEN) socket.send(watchMessage(watchlist))
  }, [watchlist])

  // Opening or closing the logs panel; onopen asks when the socket isn't open yet
  useEffect(() => {
    logsRef.current = logs
    const socket = socketRef.current
    if (socket?.readyState === WebSocket.OPEN) socket.send(watchLogsMessage(logs))
  }, [logs])

  // The first chart with the MIS, or no more of them; onopen asks when the socket isn't open yet
  useEffect(() => {
    if (internalsRef.current === internals) return
    internalsRef.current = internals
    const socket = socketRef.current
    if (socket?.readyState === WebSocket.OPEN) socket.send(watchInternalsMessage(internals))
  }, [internals])

  // The Open dialog's instrument; onopen asks when the socket isn't open yet
  const entryKey = entryWatch ? JSON.stringify(entryWatch) : null
  useEffect(() => {
    entryWatchRef.current = entryWatch
    const socket = socketRef.current
    if (socket?.readyState === WebSocket.OPEN) socket.send(entryWatchMessage(entryWatch))
    // entryWatch is read through its key
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entryKey])

  // The Open dialog's chain; onopen asks when the socket isn't open yet
  const chainKey = chainWatch ? JSON.stringify(chainWatch) : null
  useEffect(() => {
    chainWatchRef.current = chainWatch
    const socket = socketRef.current
    if (socket?.readyState === WebSocket.OPEN) socket.send(chainWatchMessage(chainWatch))
    // chainWatch is read through its key
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chainKey])

  // The same set in another order is the same key: nothing is sent again
  const key = subscriptionsKey(subscriptions)
  const latest = useRef(subscriptions)
  useEffect(() => {
    latest.current = subscriptions
  })
  useEffect(() => {
    subscriptionsRef.current = distinctSubscriptions(latest.current)
    const socket = socketRef.current
    // Not open yet: onopen subscribes
    if (socket?.readyState === WebSocket.OPEN) {
      socket.send(subscribeMessage(subscriptionsRef.current))
    }
  }, [key])

  return { status, market, outdated }
}
