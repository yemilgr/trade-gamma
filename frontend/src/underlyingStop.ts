// A stop at a price of the underlying put on an option already held (spec 73,
// ADR 0033): which holdings the stop's shortcut offers on a ticker's chart, and
// what its bar needs of the one chosen. Pure: the bar itself is
// protectiveOrders.ts', and the backend decides (closing.py's
// `_protect_underlying`).

import { formatPrice, instrumentName, isStop } from './account.ts'
import { openCloseList, type PickList } from './closeList.ts'
import { protecting } from './pendingBracket.ts'
import type { Protection } from './protectiveOrders.ts'
import type { AccountMessage, OrderRow, PositionRow } from './types.ts'

/** What ⌥S can protect on a ticker's chart: its shares, at their price, and the options bought on it, at the ticker's. */
export function stoppable(account: AccountMessage | null, symbol: string): PositionRow[] {
  if (!account?.available || symbol === '') return []
  return account.positions.filter(
    (row) =>
      (row.sec_type === 'STK' && row.symbol === symbol && row.qty !== 0) ||
      (row.sec_type === 'OPT' && row.underlying === symbol && row.qty > 0),
  )
}

/** The list to choose one from, as the close list opens; null with nothing to choose from. */
export function openStopList(account: AccountMessage | null, symbol: string): PickList | null {
  const rows = stoppable(account, symbol)
  return rows.length < 2 ? null : openCloseList(rows, null, 100)
}

// What an order that protects a holding is called, in the order they are told
const NAMES = ['stop', 'trailing stop', 'take profit'] as const

function nameOf(order: OrderRow): (typeof NAMES)[number] {
  if (order.underlying_stop || isStop(order.type)) return 'stop'
  return order.type.startsWith('TRAIL') ? 'trailing stop' : 'take profit'
}

/** The stop a holding has now, for its row in the list: `Stop TSLA ≤ 396.00`, `Stop 2.10`, `Trailing stop`, `No stop`. */
export function stopNow(position: PositionRow, orders: readonly OrderRow[]): string {
  const stops = protecting(position, orders).filter((order) => nameOf(order) !== 'take profit')
  if (stops.length === 0) return 'No stop'
  if (stops.length > 1) return `${stops.length} stops`
  const { underlying_stop: watched, underlying, type, stop } = stops[0]
  if (watched) return `Stop ${underlying} ${watched.above ? '≥' : '≤'} ${formatPrice(watched.price)}`
  if (!isStop(type)) return 'Trailing stop'
  return stop === null ? 'Stop' : `Stop ${formatPrice(stop)}`
}

/**
 * The option as the bar needs it on its underlying's chart, with the ticker at
 * `spot`: null when it can't have one (no option bought on that ticker). As a
 * long's for a call, which loses as the ticker falls, and as a short's for a put.
 */
export function underlyingProtectionOf(
  account: AccountMessage | null,
  id: number,
  symbol: string,
  spot: number | null,
): Protection | null {
  const held = stoppable(account, symbol).find((row) => row.id === id && row.sec_type === 'OPT')
  if (!account?.available || !held || !Number.isInteger(held.qty) || held.strike === null || !held.right) return null
  const legs = protecting(held, account.orders)
  // With nothing but Underlying stops they are moved, each with its quantity
  const moves = legs.length > 0 && legs.every((order) => order.underlying_stop)
  const covered = legs.reduce((sum, order) => sum + (order.remaining ?? order.qty), 0)
  return {
    id: held.id,
    name: instrumentName(held),
    quantity: held.qty,
    long: held.right !== 'P',
    // The price is the ticker's, a stock or an index: on the cent
    option: false,
    index: false,
    last: spot,
    underlying: {
      symbol,
      contract: `${moves ? covered : held.qty} × ${held.strike} ${held.right}`,
      replaces: moves ? [] : NAMES.filter((name) => legs.some((order) => nameOf(order) === name)),
    },
  }
}
