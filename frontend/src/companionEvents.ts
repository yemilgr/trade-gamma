// What wakes the companion by itself (spec 57, spec 70): a setup a detector
// confirmed (setupWakes.ts), the invalidation of the recommendation a holding
// was taken from (cardStates.ts), S4's hour with a holding open, an execution of the
// account, the price near a holding's stop or take profit, and the review of
// what is held; and the queue of what waits for the backend, which holds the
// limits. Level crossings, walls and RVOL are alerts for the user alone. Pure.

import { S4_MINUTE, type Signal } from './detectors.ts'
import type { FillMark } from './fillMarks.ts'
import type { OrMinutes } from './indicators.ts'
import { clockOf, dateET, minuteET } from './time.ts'
import type { AccountMessage, OrderRow, PositionRow } from './types.ts'

/** The opening range the companion uses of a source chart: the one it shows, else 15 minutes. */
export function rangeOf(config: { indicators: { openingRange: boolean }; orMinutes: OrMinutes }): OrMinutes {
  return config.indicators.openingRange ? config.orMinutes : 15
}

/** A confirmed setup as the backend takes it. */
export type WakeSetup = Omit<Signal, 'blocked'>

/**
 * Something that happened to a ticker; its key is the same for two pages that
 * saw it. setup: what there is to judge. once: it doesn't happen again.
 */
export type Happened = { symbol: string; key: string; text: string; setup?: WakeSetup; once?: boolean }

const holdingsOf = (account: AccountMessage | null): PositionRow[] =>
  account?.available && !account.stale ? account.positions.filter((row) => row.qty !== 0) : []

/** The tickers the account holds something of, an option's under its underlying. */
export function heldTickers(account: AccountMessage | null): string[] {
  return [...new Set(holdingsOf(account).flatMap((row) => row.underlying ?? []))]
}

/** S4's hour (spec 70) for each ticker with a holding still open at now (ms): options from 15:30 ET, shares from 15:55. */
export function s4Wakes(account: AccountMessage | null, now: number): Happened[] {
  const minute = minuteET(now / 1000)
  const woken = new Map<string, Happened>()
  for (const { underlying, sec_type } of holdingsOf(account)) {
    const what = sec_type === 'OPT' ? 'options' : 'shares'
    if (underlying === null || minute < S4_MINUTE[what]) continue
    const key = `s4:${dateET(new Date(now))}:${what}`
    const text = `it is ${clockOf(S4_MINUTE[what])} ET (S4) and ${what} are still open`
    woken.set(`${underlying} ${what}`, { symbol: underlying, key, text, once: true })
  }
  return [...woken.values()]
}

// An execution older than this was recorded late (the app opened, or IB came back)
const FILL_AGE_MS = 10 * 60_000

/**
 * What an execution's mark wakes the companion with at now (ms), if the
 * execution (executed, Unix seconds) is recent.
 */
export function fillWake(mark: FillMark, executed: number, now: number): Happened | null {
  if (now - executed * 1000 > FILL_AGE_MS) return null
  const { symbol, sec_type, expiry, strike, right, action, shares, price } = mark
  const name = sec_type === 'OPT' ? `${symbol} ${expiry} ${strike} ${right}` : symbol
  return { symbol, key: `fill:${mark.id}:${shares}`, text: `an execution: ${action} ${shares} ${name} at ${price}` }
}

// The last part of the way from the average price to an exit that wakes it
const NEAR = 0.2
const STOP_TYPES = ['STP', 'STP LMT', 'TRAIL', 'TRAIL LIMIT']
const TOUCH_TYPES = ['MIT', 'LIT']

// The price of an order that closes row, and whether it is a stop; null for any other order
function exitOf(order: OrderRow, row: PositionRow): { kind: 'stop' | 'target'; price: number } | null {
  if (order.con_id !== row.id || order.side !== (row.qty > 0 ? 'SELL' : 'BUY')) return null
  const stop = STOP_TYPES.includes(order.type)
  if (!stop && order.type !== 'LMT' && !TOUCH_TYPES.includes(order.type)) return null
  const price = order.type === 'LMT' ? order.limit : order.stop
  return price === null ? null : { kind: stop ? 'stop' : 'target', price }
}

/** When a holding's price gets near its stop or its take profit. */
export class Proximity {
  private near = new Set<string>()

  /**
   * The exits the price entered the last 20 % of the way to. priceOf gives a
   * ticker's live price; an option, or a ticker with none, goes by the account's.
   */
  look(account: AccountMessage | null, priceOf: (symbol: string) => number | null): Happened[] {
    if (!account?.available || account.stale) return []
    const near = new Set<string>()
    const entered: Happened[] = []
    for (const row of holdingsOf(account)) {
      const symbol = row.underlying
      if (symbol === null) continue
      const marked = row.market_value !== null && row.cost ? (row.avg_price * row.market_value) / row.cost : null
      const price = row.sec_type === 'STK' ? (priceOf(symbol) ?? marked) : marked
      if (price === null) continue
      // A leg of an entry still to fill (its parent is alive) protects nothing yet
      const parents = new Set(account.orders.flatMap((one) => (one.con_id === row.id && one.order_id ? [one.order_id] : [])))
      for (const order of account.orders) {
        if (order.parent_id !== null && parents.has(order.parent_id)) continue
        const exit = exitOf(order, row)
        if (!exit) continue
        const way = Math.abs(exit.price - row.avg_price)
        if (way === 0 || Math.abs(price - exit.price) > way * NEAR + 1e-9) continue
        // A trailing stop moves: it is the same order, near still
        const id = `${row.id}:${order.id}`
        near.add(id)
        if (this.near.has(id)) continue
        const name = exit.kind === 'stop' ? 'stop' : 'take profit'
        entered.push({
          symbol,
          key: `near:${row.id}:${exit.kind}:${exit.price}`,
          text: `the price of ${symbol} is close to its ${name} ${exit.price}`,
        })
      }
    }
    this.near = near
    return entered
  }

  reset() {
    this.near.clear()
  }
}

export type Wake = { key: string; text: string; age: number; setup?: WakeSetup }
export type Asking = { symbol: string; wakes: Wake[] }

// As the backend calls it
const REVIEW = 'review'
const REVIEW_TEXT = 'periodic review of the open holding'
// What happened longer ago than this is old news
const EVENT_AGE_MS = 15 * 60_000
// The longest it waits before asking the backend again: the limits may have changed
const MAX_WAIT_SECONDS = 60

type Ticker = {
  events: Map<string, { text: string; at: number; setup?: WakeSetup }>
  // Not asked before these (ms)
  eventsAt: number
  reviewAt: number
}

/**
 * What waits to be asked of each ticker. What arrives while the backend says
 * to wait goes with what waited, in one call.
 */
export class WakeQueue {
  private tickers = new Map<string, Ticker>()
  // What happens once and was added
  private had = new Set<string>()

  private of(symbol: string): Ticker {
    let ticker = this.tickers.get(symbol)
    if (!ticker) this.tickers.set(symbol, (ticker = { events: new Map(), eventsAt: 0, reviewAt: 0 }))
    return ticker
  }

  add({ symbol, key, text, setup, once }: Happened, now: number) {
    const { events } = this.of(symbol)
    if (once) {
      if (this.had.has(`${symbol} ${key}`)) return
      this.had.add(`${symbol} ${key}`)
    }
    if (!events.has(key)) events.set(key, { text, at: now, ...(setup && { setup }) })
  }

  /** The next to ask about at now (ms): what happened first, then the held tickers due a review. */
  next(held: readonly string[], now: number): Asking | null {
    const review: Wake = { key: REVIEW, text: REVIEW_TEXT, age: 0 }
    for (const [symbol, ticker] of this.tickers) {
      // Its age doesn't count while the backend had it wait
      for (const [key, { at }] of ticker.events) {
        if (now - Math.max(at, ticker.eventsAt) > EVENT_AGE_MS) ticker.events.delete(key)
      }
      if (ticker.events.size === 0 || now < ticker.eventsAt) continue
      const wakes = [...ticker.events].map(([key, { at, ...event }]) => ({ key, ...event, age: Math.round((now - at) / 1000) }))
      ticker.events.clear()
      return { symbol, wakes: held.includes(symbol) ? [...wakes, review] : wakes }
    }
    const due = held.find((symbol) => this.of(symbol).events.size === 0 && now >= this.of(symbol).reviewAt)
    return due === undefined ? null : { symbol: due, wakes: [review] }
  }

  /** What the backend said of what was asked at now (ms). */
  answered(
    { symbol, wakes }: Asking,
    { retry_in, paused }: { retry_in: number | null; paused: string | null },
    now: number,
  ) {
    const ticker = this.of(symbol)
    const until = now + Math.min(retry_in ?? MAX_WAIT_SECONDS, MAX_WAIT_SECONDS) * 1000
    const events = wakes.filter((wake) => wake.key !== REVIEW)
    if (retry_in === null || paused !== null || events.length === 0) {
      ticker.reviewAt = until
      return
    }
    ticker.events = new Map([
      ...events.map(({ key, age, ...event }) => [key, { ...event, at: now - age * 1000 }] as const),
      ...ticker.events,
    ])
    ticker.eventsAt = until
  }

  /** A call that failed: what woke it is dropped, and the ticker waits. */
  failed({ symbol }: Asking, now: number) {
    const ticker = this.of(symbol)
    ticker.eventsAt = ticker.reviewAt = now + MAX_WAIT_SECONDS * 1000
  }
}
