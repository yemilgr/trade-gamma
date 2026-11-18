// What's of a ticker rather than of a chart (spec 17): its live data, kept
// once however many charts show it, and let go of once none does; and the
// live candles, handed to the charts of their ticker and interval. Pure but
// for CandleListeners.

import type { Interval } from './interval.ts'
import { subscriptionKey } from './ws.ts'
import type {
  BookSample,
  Candle,
  CandleMessage,
  ContractGreeks,
  ContractSpotMessage,
  InternalMessage,
  Group,
  LiquidityMessage,
  LiveMessage,
  Profile,
} from './types.ts'

export type TickerData = {
  // Its last price heard; null until one is
  spot: number | null
  // The groups of trades and the samples of the book heard since a chart
  // first had it
  groups: Group[]
  samples: BookSample[]
  // What the backend last said of its liquidity
  liquidity: LiquidityMessage | null
  // Its live GEX profile, the last of the cycle's or of /api/profile; null
  // until one comes
  profile: Profile | null
  // How many of the cycle's profiles were heard: each a new recording
  cycles: number
}

// By ticker, those the charts have
export type TickersData = Record<string, TickerData>

const NOTHING_HEARD: TickerData = {
  spot: null,
  groups: [],
  samples: [],
  liquidity: null,
  profile: null,
  cycles: 0,
}

/** The key of what a ticker has of a session: today's (null) or a past one's (a date). */
export function sessionKey(symbol: string, session: string | null): string {
  return JSON.stringify([symbol, session])
}

/** The ticker and session of a sessionKey. */
export function ofSessionKey(key: string): { symbol: string; session: string | null } {
  const [symbol, session] = JSON.parse(key) as [string, string | null]
  return { symbol, session }
}

/** Record with just those of keys, the same record if it has no other. */
export function only<T>(record: Record<string, T>, keys: string[]): Record<string, T> {
  const wanted = new Set(keys)
  const kept = Object.entries(record).filter(([key]) => wanted.has(key))
  return kept.length === Object.keys(record).length ? record : Object.fromEntries(kept)
}

/** Data with an entry for each of symbols, and no other: the same data if it has just those. */
export function keepTickers(data: TickersData, symbols: string[]): TickersData {
  const wanted = new Set(symbols)
  const kept = Object.keys(data)
  if (kept.length === wanted.size && kept.every((symbol) => wanted.has(symbol))) return data
  return Object.fromEntries(symbols.map((symbol) => [symbol, data[symbol] ?? NOTHING_HEARD]))
}

/** Data with message given to its ticker; a ticker it doesn't have ignores it. */
export function receive(data: TickersData, message: LiveMessage): TickersData {
  if (message.type === 'candle') return data
  const symbol = message.type === 'profile' ? message.profile.symbol : message.symbol
  if (!(symbol in data)) return data
  return { ...data, [symbol]: heard(data[symbol], message) }
}

/** Data with profile, as /api/profile answered it, its ticker's live one, unless it has a newer one. */
export function withLiveProfile(data: TickersData, profile: Profile): TickersData {
  const before = data[profile.symbol]
  if (!before || (before.profile && Date.parse(before.profile.ts) > Date.parse(profile.ts))) {
    return data
  }
  return { ...data, [profile.symbol]: { ...before, profile } }
}

function heard(before: TickerData, message: Exclude<LiveMessage, { type: 'candle' }>): TickerData {
  switch (message.type) {
    case 'spot':
      return { ...before, spot: message.price }
    case 'trades':
      return { ...before, groups: [...before.groups, ...message.groups] }
    case 'book':
      return { ...before, samples: [...before.samples, message.sample] }
    case 'liquidity':
      return { ...before, liquidity: message }
    case 'profile':
      return { ...before, profile: message.profile, cycles: before.cycles + 1 }
  }
}

/**
 * Who hears the live candles of each ticker and interval: the charts live
 * on them. A candle goes straight to each chart's own, one by one, rather
 * than through state, where React could batch two into one render.
 */
export class CandleListeners {
  private readonly listeners = new Map<string, Set<(candle: Candle) => void>>()

  /** Hear each candle of symbol at interval; returns what stops hearing them. */
  listen(symbol: string, interval: Interval, listener: (candle: Candle) => void): () => void {
    const key = subscriptionKey({ symbol, interval })
    const those = this.listeners.get(key) ?? new Set()
    those.add(listener)
    this.listeners.set(key, those)
    return () => {
      those.delete(listener)
      if (those.size === 0 && this.listeners.get(key) === those) this.listeners.delete(key)
    }
  }

  private readonly contractListeners = new Map<number, Set<(price: number, ts: number) => void>>()

  /** Hear each price of the contract (spec 31) with its time in Unix seconds; returns what stops hearing them. */
  listenContract(conId: number, listener: (price: number, ts: number) => void): () => void {
    const those = this.contractListeners.get(conId) ?? new Set()
    those.add(listener)
    this.contractListeners.set(conId, those)
    return () => {
      those.delete(listener)
      if (those.size === 0 && this.contractListeners.get(conId) === those) {
        this.contractListeners.delete(conId)
      }
    }
  }

  private readonly greeksListeners = new Map<number, Set<(greeks: ContractGreeks) => void>>()

  /** Hear each greeks update of the contract; returns what stops hearing them. */
  listenContractGreeks(conId: number, listener: (greeks: ContractGreeks) => void): () => void {
    const those = this.greeksListeners.get(conId) ?? new Set()
    those.add(listener)
    this.greeksListeners.set(conId, those)
    return () => {
      those.delete(listener)
      if (those.size === 0 && this.greeksListeners.get(conId) === those) {
        this.greeksListeners.delete(conId)
      }
    }
  }

  /** Hand message's price to those hearing its contract. */
  sendContract(message: ContractSpotMessage) {
    if (message.greeks) {
      for (const listener of this.greeksListeners.get(message.con_id) ?? []) listener(message.greeks)
    }
    const ts = Date.parse(message.ts) / 1000
    for (const listener of this.contractListeners.get(message.con_id) ?? []) {
      listener(message.price, ts)
    }
  }

  private readonly internalListeners = new Set<(message: InternalMessage) => void>()

  /** Hear each live value of the market internals; returns what stops hearing them. */
  listenInternal(listener: (message: InternalMessage) => void): () => void {
    this.internalListeners.add(listener)
    return () => {
      this.internalListeners.delete(listener)
    }
  }

  /** Hand message's value to those hearing the internals. */
  sendInternal(message: InternalMessage) {
    for (const listener of this.internalListeners) listener(message)
  }

  /** Hand message's candle to those hearing its ticker and interval. */
  send(message: CandleMessage) {
    for (const listener of this.listeners.get(subscriptionKey(message)) ?? []) {
      listener(message.bar)
    }
  }
}
