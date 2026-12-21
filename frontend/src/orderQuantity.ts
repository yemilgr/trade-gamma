// Changing what a live order has left to fill (ADR 0019): which orders change
// with it, how far it may go and what the dialog says. Pure: the backend
// checks the same and decides.

import { groupOrders, instrumentName, isStopOrder, orderName } from './account.ts'
import type { AccountMessage, OrderRow, PositionRow } from './types.ts'

export type Resize = {
  // The order asked about, and what it has left to fill
  row: OrderRow
  current: number
  // All the orders that change with it (its Bracket or OCA group), it included
  rows: OrderRow[]
  // The entry among them, if it still rests: the group is then not an exit
  entry: OrderRow | null
  // The most an exit may be raised to; null for an entry (the Daily Loss
  // Limit is the backend's to check)
  max: number | null
  // Whether the holding has an Open only partly filled, with legs: the exit
  // can't grow until it fills or is cancelled
  openPartlyFilled: boolean
  // The size of the holding an exit closes; null for an entry
  held: number | null
  // What the other stops on that holding already cover
  otherStops: number
}

const stopsLoss = (row: OrderRow) => isStopOrder(row) || row.type === 'TRAIL'

const left = (row: OrderRow) => row.remaining ?? row.qty

/** The orders IB treats as one with this one: itself, or its Bracket's (empty when gone). */
export function groupRowsOf(id: number, orders: OrderRow[]): OrderRow[] {
  for (const item of groupOrders(orders)) {
    const rows = item.kind === 'single' ? [item.row] : item.rows
    // The one asked about first: the backend is addressed by it
    if (rows.some((row) => row.id === id)) return [...rows].sort((a, b) => Number(b.id === id) - Number(a.id === id))
  }
  return []
}

// What the exits (or stops) outside the group cover of the holding: each
// Bracket or OCA group once, by its largest order
function covered(orders: OrderRow[], group: OrderRow[], held: PositionRow, side: string): number {
  const resting = new Set(orders.filter((row) => row.order_id !== 0).map((row) => row.order_id))
  const sizes = new Map<string | number, number>()
  for (const row of orders) {
    if (row.con_id !== held.id || row.side !== side || group.some((other) => other.id === row.id)) continue
    if (row.parent_id !== null && resting.has(row.parent_id)) continue
    const key = row.parent_id ?? row.oca_group ?? (row.order_id || row.id)
    sizes.set(key, Math.max(sizes.get(key) ?? 0, left(row)))
  }
  return [...sizes.values()].reduce((sum, size) => sum + size, 0)
}

// Whether a leg on the closing side hangs from an Open only partly filled: it
// covers what has filled, so no exit grows beside it
function hasPartlyFilledOpen(orders: OrderRow[], held: PositionRow, side: string): boolean {
  const rows = orders.filter((row) => row.con_id === held.id)
  const filling = new Set(rows.filter((row) => row.order_id !== 0 && left(row) < row.qty).map((row) => row.order_id))
  return rows.some((row) => row.side === side && row.parent_id !== null && filling.has(row.parent_id))
}

/** What changing the quantity of the order `id` involves; null once it is gone. */
export function resizeOf(id: number, account: AccountMessage | null): Resize | null {
  if (!account?.available) return null
  const rows = groupRowsOf(id, account.orders)
  if (rows.length === 0) return null
  const row = rows[0]
  const entry = rows.find((parent) => rows.some((leg) => leg.parent_id === parent.order_id)) ?? null
  const position = account.positions.find((p) => p.id === row.con_id)
  const closes = position !== undefined && position.qty !== 0 && position.qty > 0 === (row.side === 'SELL')
  const exit = entry === null && closes ? position : null
  const openPartlyFilled = exit !== null && hasPartlyFilledOpen(account.orders, exit, row.side)
  const room = exit ? Math.max(Math.abs(exit.qty) - covered(account.orders, rows, exit, row.side), 0) : null
  return {
    row,
    current: left(row),
    rows,
    entry,
    max: openPartlyFilled ? Math.min(...rows.map(left)) : room,
    openPartlyFilled,
    held: exit ? Math.abs(exit.qty) : null,
    otherStops: exit
      ? covered(account.orders.filter(stopsLoss), rows, exit, row.side)
      : 0,
  }
}

/** The quantity typed, or why it can't be sent. */
export function quantityOf(text: string, resize: Resize): { quantity: number } | { error: string } {
  const quantity = Number(text.trim())
  if (!/^\d+$/.test(text.trim()) || quantity < 1) return { error: 'Enter a whole number, 1 or more' }
  const raises = resize.rows.some((row) => left(row) < quantity)
  if (raises && resize.max !== null && quantity > resize.max) {
    if (!resize.openPartlyFilled) return { error: `At most ${resize.max}` }
    return {
      error: `The holding has a partly filled Open: at most ${resize.max} until it fills or is cancelled`,
    }
  }
  return { quantity }
}

/** Whether sending `quantity` would change anything. */
export function changesQuantity(quantity: number, resize: Resize): boolean {
  return resize.rows.some((row) => left(row) !== quantity)
}

export function unitOf(resize: Resize): string {
  return ['OPT', 'FUT'].includes(resize.row.sec_type) ? 'Contracts' : 'Shares'
}

export function quantityQuestion(resize: Resize): string {
  return `Change the quantity on ${instrumentName(resize.row)}`
}

/** The orders that change together, when more than the one asked about. */
export function alsoChanges(resize: Resize): string | null {
  if (resize.rows.length < 2) return null
  const named = resize.rows.map((row) => `${row.side} ${orderName(row)}`)
  return `Changes together: ${named.join(', ')}`
}

/** What of the holding `quantity` would leave with no stop, when the group has one. */
export function uncoveredWarning(quantity: number, resize: Resize): string | null {
  if (resize.held === null || !resize.rows.some(stopsLoss)) return null
  const without = resize.held - resize.otherStops - quantity
  return without > 0 ? `${without} of ${resize.held} would be left without a stop` : null
}
