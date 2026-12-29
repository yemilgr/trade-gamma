// Order lines (spec 32, ADR 0007; spec 34): the account's live orders with a
// price on the contract a contract chart shows, or on the stock of a ticker
// chart, as lines that can be dragged to a new price; and an option's
// Underlying stop on its underlying's chart (spec 69). Pure: the drawing and the mouse are in chart/orderLinesPrimitive.ts
// and GexChart.

import { formatPrice, instrumentName, isStop, onTickerChart } from './account.ts'
import { pointsLabel } from './bracket.ts'
import type { ContractTarget } from './contractChart.ts'
import { isContinuous } from './futures.ts'
import { INDICES } from './launcher.ts'
import { underlyingStopProblem } from './openOrder.ts'
import { groupRowsOf } from './orderQuantity.ts'
import { onTick, tickAt, type Ticking } from './tick.ts'
import type { AccountMessage, OrderRow, PositionRow, TrailRow } from './types.ts'

// What a line is: a Bracket's take profit or stop loss, a plain limit or
// stop, any other priced order (locked), or a waiting entry (spec 75)
export type OrderRole = 'tp' | 'sl' | 'lmt' | 'stp' | 'other' | 'entry'

// The prices a line may be dropped on, inclusive, on the tick; null: unbounded
export type PriceRange = { min: number | null; max: number | null }

export type OrderLine = {
  // The order row's id: what the backend's PUT is addressed to
  id: number
  price: number
  role: OrderRole
  // The label's role text and the quantity still to fill, which make it
  prefix: string
  quantity: number
  // What the texts call it: the contract's name, or a stock's symbol
  name: string
  // Whether this connection can move it, and if not, why (the tooltip)
  modifiable: boolean
  lockReason: string | null
  // Whether a click on its quantity may change it (ADR 0019)
  resizable: boolean
  // What it cancels with: its OCA group, else its Bracket's parent; null on its own
  group: string | null
  // An Underlying stop's (spec 69), on its underlying's chart: whose price it
  // is, its contract (`400 C`) and whether it stops a put, over that price;
  // null for any other line
  underlying: { symbol: string; contract: string; above: boolean } | null
  // A trail's (spec 74): how far behind it is (`1.20`, `2.5%`), a Managed
  // Trail's or IB's; a Managed Trail's stop is `managed`, `paused` with its
  // trail (the line dashed)
  behind?: string
  managed?: boolean
  paused?: boolean
  // Of a Managed Trail's lines: its holding, whether it is under the price
  // (a long) and the signed holding as shown
  trail?: { conId: number; below: boolean; quantity: number }
  // A waiting entry of shares' or futures': which side of the price it stays on (an option's
  // says it in `underlying.above`)
  waiting?: { above: boolean }
  // An option's target (spec 75), the second line of its underlying stop's order: the line's id is
  // that order's, negated (`orderIdOf`)
  target?: boolean
  // Of a held option's target: its cross takes out only the target
  removesTarget?: boolean
  // The line of a waiting trail's start price, not an order: no cross, no
  // quantity
  start?: boolean
  // Of an Underlying stop, without its side: that is rangeAt's
  range: PriceRange
  // The tick at its price, and whether the option is an index's (always false for a stock)
  tick: number
  index: boolean
  // A future's line: its own tick, and, of an order that closes the holding, what its points and dollars are from
  step?: number
  closing?: { average: number; long: boolean; multiplier: number }
}

const MIN_PRICE = 0.01

// The tick rules (tick.ts) mirror the backend's (options.option_tick / on_tick, the
// indices being contracts.INDICES, which launcher.ts's INDICES mirrors); the
// backend snaps again and decides. The same sample prices are pinned on both
// sides (test_order_price.py's SNAPS, orderLines.test.ts) so they can't drift.

/** A price on the tick (the backend snaps the same way). */
export function snapToTick(price: number, index: boolean, tick?: number): number {
  return onTick(price, { index, tick })
}

// The nearest price on the tick above (or below) a reference, never at it
function strictlyAbove(reference: number, on: Ticking): number {
  const near = onTick(reference, on)
  return near > reference + 1e-9 ? near : onTick(near + tickAt(near, on), on)
}
function strictlyBelow(reference: number, on: Ticking): number {
  const near = onTick(reference, on)
  const below = near < reference - 1e-9 ? near : onTick(near - tickAt(near - 0.01, on), on)
  return Math.max(below, on.tick ?? MIN_PRICE)
}

function sameInstrument(order: OrderRow, held: PositionRow): boolean {
  return (
    order.sec_type === held.sec_type &&
    order.symbol === held.symbol &&
    order.expiry === held.expiry &&
    order.strike === held.strike &&
    order.right === held.right
  )
}

function roleOf(order: OrderRow): OrderRole {
  if (order.drawing_id) return 'entry'
  if (order.type === 'LMT') return order.parent_id !== null ? 'tp' : 'lmt'
  if (isStop(order.type)) return order.parent_id !== null ? 'sl' : 'stp'
  return 'other'
}

const LABELS: Record<Exclude<OrderRole, 'other'>, string> = {
  tp: 'TP',
  sl: 'SL',
  lmt: 'LMT',
  stp: 'STP',
  entry: 'ENTRY',
}
const NAMES: Record<OrderRole, string> = {
  tp: 'take profit',
  sl: 'stop loss',
  lmt: 'limit order',
  stp: 'stop order',
  other: 'order',
  entry: 'waiting entry',
}

function lockReason(order: OrderRow, stale: boolean): string | null {
  if (stale) return 'IB is not connected'
  if (order.modifiable) return null
  if (!order.underlying_stop && order.type !== 'LMT' && !isStop(order.type)) return 'Only a limit or a stop order can be changed here'
  if (order.order_id === 0) return 'Placed in TWS: change its price there'
  return 'Placed by another application: only the master API client can change it'
}

// Where its price may go, as the backend's side rule has it: a limit is a
// take profit and a stop a stop loss, against its resting parent's price or
// else, if it closes the holding, the holding's average price per share.
// With no holding (held undefined: a stock with no position, say) nothing is
// closed, so an order that protects nothing is free above a cent
function rangeOf(order: OrderRow, orders: OrderRow[], held: PositionRow | undefined, on: Ticking): PriceRange {
  const free: PriceRange = { min: MIN_PRICE, max: null }
  if (order.type !== 'LMT' && !isStop(order.type)) return free
  // The entry of a Bracket: short of its take profit and beyond its stop loss
  // (the other way round for a short), as closing._refuse_past_legs has it
  const legs = orders.filter((row) => row.parent_id === order.order_id && order.order_id !== 0)
  if (legs.length > 0) {
    const range: PriceRange = { min: MIN_PRICE, max: null }
    for (const leg of legs) {
      const price = leg.type === 'LMT' ? leg.limit : isStop(leg.type) ? leg.stop : null
      if (price === null) continue
      const up = leg.side === 'SELL'
      if ((leg.type === 'LMT') === up) {
        const max = strictlyBelow(price, on)
        range.max = range.max === null ? max : Math.min(range.max, max)
      } else {
        const min = strictlyAbove(price, on)
        range.min = Math.max(range.min ?? MIN_PRICE, min)
      }
    }
    return range
  }
  let reference: number | null = null
  const parent =
    order.parent_id === null ? undefined : orders.find((row) => row.order_id === order.parent_id)
  if (parent !== undefined) {
    reference = parent.type === 'LMT' ? parent.limit : isStop(parent.type) ? parent.stop : null
  } else {
    const closes = held !== undefined && ((held.qty > 0 && order.side === 'SELL') || (held.qty < 0 && order.side === 'BUY'))
    if (closes) reference = held.avg_price
  }
  if (reference === null) return free
  // Selling closes a long, whose profit lies above what it cost
  const up = order.side === 'SELL'
  const profit = order.type === 'LMT'
  if (profit === up) return { min: strictlyAbove(reference, on), max: null }
  return { min: MIN_PRICE, max: strictlyBelow(reference, on) }
}

/** A line's quantity as its label ends: `2`, or `5 × 400 C` for an Underlying stop, whose contract isn't the chart's. */
export function quantityLabel(line: Pick<OrderLine, 'quantity' | 'underlying'>): string {
  return line.underlying ? `${line.quantity} × ${line.underlying.contract}` : String(line.quantity)
}

/** A line's label with the price it is shown at (`TP 4.20 · 2`, `TRAIL 612.40 · 1.20 behind · 5`). */
export function lineLabel(
  line: Pick<OrderLine, 'prefix' | 'quantity' | 'underlying' | 'behind' | 'start' | 'step' | 'closing'>,
  price: number,
): string {
  if (line.start) return `${line.prefix} ${formatPrice(price)}`
  const behind = line.behind ? ` · ${line.behind} behind` : ''
  const { step, closing, quantity } = line
  const said =
    step !== undefined && closing !== undefined
      ? pointsLabel(price, closing.average, closing.long, step,
          (closing.long ? 1 : -1) * (price - closing.average) * quantity * closing.multiplier)
      : formatPrice(price)
  return `${line.prefix} ${said}${behind} · ${quantityLabel(line)}`
}

/**
 * The lines to draw on a contract chart: the account's orders on the
 * contract (found by the position's instrument, since order rows carry no
 * conId) that have a price, newest first. None while the position isn't in
 * the account. With the account stale every line is locked.
 */
export function orderLines(
  target: ContractTarget,
  account: AccountMessage | null,
  trails: readonly TrailRow[] = NO_TRAILS,
): OrderLine[] {
  if (!account?.available) return []
  const held = account.positions.find((position) => position.id === target.conId)
  if (!held) return []
  return build(
    account.orders.filter((order) => sameInstrument(order, held)),
    account,
    held,
    target.name,
    held.symbol in INDICES,
    trails,
  )
}

/**
 * The lines to draw on a ticker's chart (spec 34): the account's stock orders
 * on the symbol that have a price, newest first, the options on it left out; on
 * a continuous future's chart, the orders of the month it follows, on its tick.
 * The tick is a cent and the lines are named by the symbol. The holding, if
 * any, is the reference of an order that closes it; with none every order
 * that protects nothing is free above a cent.
 */
export function stockLines(
  symbol: string,
  account: AccountMessage | null,
  trails: readonly TrailRow[] = NO_TRAILS,
): OrderLine[] {
  if (!account?.available) return []
  // Found by sec_type and symbol because order rows carry no conId; two
  // positions of the same symbol's stock are not told apart (the first wins)
  const held = account.positions.find((p) => onTickerChart(p, symbol))
  const orders = account.orders.filter((order) => onTickerChart(order, symbol))
  const month = isContinuous(symbol) ? (held ?? orders[0]) : undefined
  return build(orders, account, held, month ? instrumentName(month) : symbol, false, trails)
}

/**
 * What a ticker's chart draws of its options, newest first: their Underlying
 * stops (spec 69), at the price of the underlying each waits for, on the cent,
 * with or without the holding; the target that order carries (spec 75), a line
 * of its own; and the entries waiting for a price of the underlying.
 */
export function underlyingStopLines(
  symbol: string,
  account: AccountMessage | null,
  trails: readonly TrailRow[] = NO_TRAILS,
): OrderLine[] {
  if (!account?.available) return []
  const mine = account.orders.filter((order) => order.underlying === symbol)
  const lines = mine
    .flatMap((order) => [...stopAndTarget(symbol, order, mine, account, trails), ...entryLine(symbol, order, mine, account.stale)])
    .sort((a, b) => orderIdOf(b) - orderIdOf(a))
  return withStartLines(lines, trails)
}

/** The id of the order a line is of: what the backend is told. */
export function orderIdOf(line: Pick<OrderLine, 'id' | 'target'>): number {
  return line.target ? -line.id : line.id
}

// What the lines of an option's order say of it, on its underlying's chart
function optionLine(symbol: string, order: OrderRow, above: boolean, stale: boolean) {
  return {
    ...common(order, stale),
    name: instrumentName(order),
    underlying: { symbol, contract: `${order.strike} ${order.right}`, above },
    range: { min: MIN_PRICE, max: null } as PriceRange,
    tick: MIN_PRICE,
    index: false,
  }
}

// The entry `order` hangs from while it still waits with nothing filled
function waitingParent(order: OrderRow, orders: readonly OrderRow[]): OrderRow | undefined {
  return orders.find(
    (row) => row.order_id === order.parent_id && row.waits_for && (row.remaining ?? row.qty) === row.qty,
  )
}

// Short of `price`, or past it with `above`
const beyond = (price: number, above: boolean): PriceRange =>
  above
    ? { min: strictlyAbove(price, { index: false }), max: null }
    : { min: MIN_PRICE, max: strictlyBelow(price, { index: false }) }

function stopAndTarget(
  symbol: string,
  order: OrderRow,
  orders: OrderRow[],
  account: Extract<AccountMessage, { available: true }>,
  trails: readonly TrailRow[],
): OrderLine[] {
  const stop = order.underlying_stop
  if (!stop) return []
  const held = account.positions.find((position) => position.id === order.con_id)
  const entry = waitingParent(order, orders)?.waits_for
  // Only a target (spec 76): one line, whose cross cancels the order
  if (stop.price === null)
    return [
      {
        ...optionLine(symbol, order, !stop.above, account.stale),
        id: -order.id,
        target: true,
        price: stop.target!,
        role: 'tp',
        prefix: LABELS.tp,
      },
    ]
  const lines: OrderLine[] = [
    {
      ...optionLine(symbol, order, stop.above, account.stale),
      price: stop.price,
      role: 'sl',
      prefix: LABELS.sl,
      // While its entry waits, both stay on their sides of it
      ...(entry ? { range: beyond(entry.price, stop.above) } : {}),
      ...underlyingTrailOf(order, trails, held),
    },
  ]
  if (stop.target === undefined) return lines
  // One order, two lines: linked, cancelled together
  const group = lines[0].group ?? `order:${order.id}`
  lines[0].group = group
  return [
    ...lines,
    {
      ...optionLine(symbol, order, !stop.above, account.stale),
      id: -order.id,
      target: true,
      ...(entry ? { range: beyond(entry.price, !stop.above) } : { removesTarget: true }),
      price: stop.target,
      role: 'tp',
      prefix: LABELS.tp,
      resizable: false,
      group,
    },
  ]
}

// The entry of an option that waits for a price of the underlying: it stays between its stop and its target
function entryLine(symbol: string, order: OrderRow, orders: OrderRow[], stale: boolean): OrderLine[] {
  const waits = order.waits_for
  if (!waits) return []
  const stop = orders.find((row) => row.parent_id === order.order_id && row.underlying_stop)?.underlying_stop
  const range: PriceRange = { min: MIN_PRICE, max: null }
  for (const [price, above] of [[stop?.price, !stop?.above], [stop?.target, stop?.above]] as const) {
    if (price === undefined || price === null) continue
    const side = beyond(price, above === true)
    range.min = Math.max(range.min!, side.min ?? MIN_PRICE)
    range.max = side.max ?? range.max
  }
  // Once partly filled it has triggered: a new price would hold back the rest
  const filled = (order.remaining ?? order.qty) < order.qty
  return [
    {
      ...optionLine(symbol, order, waits.above, stale),
      ...(filled ? { modifiable: false, lockReason: 'Partly filled: it has already triggered' } : {}),
      price: waits.price,
      role: 'entry',
      prefix: LABELS.entry,
      range,
    },
  ]
}

/** All the lines of a ticker's chart, newest first: its shares' and its options' Underlying stops. */
export function tickerLines(
  symbol: string,
  account: AccountMessage | null,
  trails: readonly TrailRow[] = NO_TRAILS,
): OrderLine[] {
  const own = stockLines(symbol, account, trails)
  return [...own, ...underlyingStopLines(symbol, account, trails)].sort((a, b) => b.id - a.id)
}

// A holding's average entry price per unit, and its side
export type HeldEntry = { price: number; long: boolean }

/**
 * The entry of what a chart shows, while it is held: of the contract's
 * position, else of the ticker's shares (its line and the shade towards its
 * profit). Null with nothing held or no account; a stale account's holds,
 * as last heard.
 */
export function heldEntry(
  contract: { conId: number } | null,
  symbol: string,
  account: AccountMessage | null,
): HeldEntry | null {
  if (!account?.available) return null
  const held = account.positions.find((p) =>
    contract !== null ? p.id === contract.conId : onTickerChart(p, symbol),
  )
  if (!held || held.qty === 0 || !(held.avg_price > 0)) return null
  return { price: held.avg_price, long: held.qty > 0 }
}

// What a line has whatever its price is of
function common(order: OrderRow, stale: boolean) {
  const reason = lockReason(order, stale)
  return {
    id: order.id,
    quantity: order.remaining ?? order.qty,
    modifiable: reason === null,
    lockReason: reason,
    resizable: order.resizable && !stale,
    group: order.oca_group ?? (order.parent_id === null ? null : `parent:${order.parent_id}`),
  }
}

function build(
  orders: OrderRow[],
  account: Extract<AccountMessage, { available: true }>,
  held: PositionRow | undefined,
  name: string,
  index: boolean,
  trails: readonly TrailRow[],
): OrderLine[] {
  const lines = orders
    .filter((order) => (order.stop ?? order.limit) !== null)
    .sort((a, b) => b.id - a.id)
    .map((order) => {
      const price = (order.stop ?? order.limit)!
      const role = roleOf(order)
      // A future's tick is its own, whatever the price
      const step = order.sec_type === 'FUT' ? (held?.tick ?? order.tick ?? undefined) : undefined
      const on = { index, tick: step }
      const closes = held !== undefined && order.side === (held.qty > 0 ? 'SELL' : 'BUY')
      const multiplier = held?.multiplier
      const own = {
        ...common(order, account.stale),
        price,
        role,
        prefix: role === 'other' ? order.type : LABELS[role],
        name,
        underlying: null,
        // A limit is come back to, a stop broken through
        ...(order.drawing_id ? { waiting: { above: (order.type !== 'LMT') === (order.side === 'BUY') } } : {}),
        range: rangeOf(order, account.orders, held, on),
        tick: tickAt(price, on),
        index,
        ...(step === undefined
          ? {}
          : {
              step,
              ...(closes && multiplier ? { closing: { average: held!.avg_price, long: held!.qty > 0, multiplier } } : {}),
            }),
      }
      return { ...own, ...trailOf(order, trails, held) }
    })
  return withStartLines(lines, trails)
}

// One start line per waiting trail, however many stops it moves
function withStartLines(lines: OrderLine[], trails: readonly TrailRow[]): OrderLine[] {
  return lines.flatMap((line, index) =>
    lines.findIndex((one) => one.trail?.conId === line.trail?.conId) === index ? startLineOf(line, trails) : [line],
  )
}

// The line with, under it in the list, the start price of the waiting trail it is the stop of
function startLineOf(line: OrderLine, trails: readonly TrailRow[]): OrderLine[] {
  const trail = line.trail && trails.find((one) => one.con_id === line.trail?.conId)
  if (!trail || trail.start_price === null) return [line]
  const start: OrderLine = {
    ...line,
    // An id of its own, the same while the trail waits
    id: -trail.con_id,
    price: trail.start_price,
    role: 'sl',
    prefix: 'TRAIL starts',
    behind: undefined,
    managed: false,
    paused: false,
    start: true,
    resizable: false,
    group: null,
    // No order: not an Underlying stop's line, whatever it is under
    underlying: null,
    range: { min: MIN_PRICE, max: null },
  }
  return [line, start]
}

const NO_TRAILS: readonly TrailRow[] = []

// What a trail makes of an order's line: IB's TRAIL says how far behind it is;
// the stop a Managed Trail moves is this client's on the holding's closing side
function trailOf(order: OrderRow, trails: readonly TrailRow[], held: PositionRow | undefined): Partial<OrderLine> {
  if (order.type === 'TRAIL') {
    const behind =
      order.trail_percent !== null && order.trail_percent !== undefined
        ? `${order.trail_percent}%`
        : order.trail_amount
          ? formatPrice(order.trail_amount)
          : undefined
    return { role: 'sl', prefix: 'TRAIL', behind }
  }
  const trail = trails.find(
    (one) =>
      one.con_id === order.con_id &&
      one.source !== 'underlying' &&
      order.side === (one.below ? 'SELL' : 'BUY') &&
      isStop(order.type) &&
      order.modifiable &&
      !order.underlying_stop,
  )
  return trail ? managedBy(trail, held) : {}
}

// The same of an option's Underlying stop, matched by the option's conId
function underlyingTrailOf(
  order: OrderRow,
  trails: readonly TrailRow[],
  held: PositionRow | undefined,
): Partial<OrderLine> {
  const trail = trails.find((one) => one.source === 'underlying' && one.con_id === order.con_id && order.modifiable)
  return trail ? managedBy(trail, held) : {}
}

// What a Managed Trail makes of the line of a stop it moves
function managedBy(trail: TrailRow, held: PositionRow | undefined): Partial<OrderLine> {
  const paused = trail.state === 'paused' || trail.lost
  return {
    role: 'sl',
    prefix: paused ? 'TRAIL paused' : 'TRAIL',
    behind: paused
      ? undefined
      : trail.mode === 'candles'
        ? `${trail.value} candles`
        : trail.distance === null
          ? undefined
          : formatPrice(trail.distance),
    managed: true,
    paused,
    trail: { conId: trail.con_id, below: trail.below, quantity: held?.qty ?? 0 },
    // May lock a profit: the backend judges it by the market
    range: { min: MIN_PRICE, max: null },
  }
}

/** The lines that cancel each other, a list per group of two or more. */
export function linkedLines(lines: readonly OrderLine[]): OrderLine[][] {
  const groups = new Map<string, OrderLine[]>()
  for (const line of lines) {
    if (line.group === null) continue
    groups.set(line.group, [...(groups.get(line.group) ?? []), line])
  }
  return [...groups.values()].filter((group) => group.length > 1)
}

/** A line and how many sit above it at its price: the one at depth 0 is on top, and grabbed. */
export type Placed = { line: OrderLine; depth: number }

/** The lines with the depth each has among those at the same price (the list's order, newest first, top). */
export function stacked(lines: readonly OrderLine[]): Placed[] {
  const seen = new Map<number, number>()
  return lines.map((line) => {
    const depth = seen.get(line.price) ?? 0
    seen.set(line.price, depth + 1)
    return { line, depth }
  })
}

// Which side of the price a line stays on, over it or under it: an Underlying stop, its target and a
// waiting entry. Null for any other
function marketSide(line: OrderLine): boolean | null {
  return line.underlying?.above ?? line.waiting?.above ?? null
}

/**
 * Where a line may go with its underlying at `spot`: an Underlying stop stays
 * short of it (under it, or over it for a put), as
 * protective.refuse_wrong_side_of_underlying has it, its target past it and a
 * waiting entry on its side of it, within the line's own range. With no price
 * heard it is left to the backend, which asks IB for one. Any other line's is
 * its own.
 */
export function rangeAt(line: OrderLine, spot: number | null): PriceRange {
  if (line.trail && spot !== null) {
    // The stop short of the market, and its start price past it
    return line.trail.below === Boolean(line.start)
      ? { min: strictlyAbove(spot, { index: line.index, tick: line.step }), max: null }
      : { min: MIN_PRICE, max: strictlyBelow(spot, { index: line.index, tick: line.step }) }
  }
  const above = marketSide(line)
  if (above === null || spot === null) return line.range
  const on = { index: line.index, tick: line.step }
  const { min, max } = line.range
  return above
    ? { min: Math.max(min ?? MIN_PRICE, strictlyAbove(spot, on)), max }
    : { min, max: Math.min(max ?? Infinity, strictlyBelow(spot, on)) }
}

// What the line may not go to, in words
function outsideReason(line: OrderLine, price: number, spot: number | null): string | null {
  const above = marketSide(line)
  const past = above !== null && spot !== null && (above ? price <= spot : price >= spot)
  if (line.role === 'entry' && past)
    return `The entry on ${line.name} must stay ${above ? 'above' : 'below'} the market (${formatPrice(spot!)})`
  if (line.underlying !== null && line.role !== 'entry' && !line.target && past)
    return underlyingStopProblem(line.underlying.symbol, price, spot!, line.underlying.above)
  if (line.trail && spot !== null) {
    const where = line.trail.below === Boolean(line.start) ? 'above' : 'below'
    const what = line.start ? "The trail's start" : 'A stop loss'
    return `${what} on ${line.name} must be ${where} the market (${formatPrice(spot)})`
  }
  const { min, max } = rangeAt(line, spot)
  const what =
    line.role === 'entry'
      ? `The entry on ${line.name}`
      : `${line.role === 'tp' || line.role === 'lmt' ? 'A take profit' : 'A stop loss'} on ${line.name}`
  if (min !== null && price < min) {
    return min === MIN_PRICE
      ? `${what} must be at least ${formatPrice(MIN_PRICE)}`
      : `${what} must be above ${formatPrice(min - line.tick)}`
  }
  if (max !== null && price > max) return `${what} must be below ${formatPrice(max + line.tick)}`
  return null
}

/**
 * Where a line is while dragged to a raw price: snapped to the tick, held at
 * the edge of its side, and, if the pointer went past it, why it can't go.
 * `spot`: the price of the chart's ticker now, which an Underlying stop's side
 * is judged by.
 */
export function priceDrag(
  line: OrderLine,
  raw: number,
  spot: number | null = null,
): { price: number; outside: string | null } {
  const snapped = Math.max(snapToTick(raw, line.index, line.step), MIN_PRICE)
  const { min, max } = rangeAt(line, spot)
  const price = Math.min(Math.max(snapped, min ?? snapped), max ?? Infinity)
  return { price, outside: price === snapped ? null : outsideReason(line, snapped, spot) }
}

export type DropOutcome =
  | { kind: 'none' }
  | { kind: 'send'; price: number; from: number }
  | { kind: 'rejected'; reason: string }

/** What letting go at a raw price does: nothing, send the new price, or reject it. */
export function dropOutcome(line: OrderLine, raw: number, spot: number | null = null): DropOutcome {
  if (!line.modifiable) return { kind: 'none' }
  const { price, outside } = priceDrag(line, raw, spot)
  if (outside !== null) return { kind: 'rejected', reason: outside }
  if (price === line.price) return { kind: 'none' }
  return { kind: 'send', price, from: line.price }
}

// Pixels the pointer must move before a press on a line is a drag
const DRAG_PIXELS = 4

/** Whether the pointer has moved far enough from where it pressed to be dragging. */
export function dragStarted(from: { x: number; y: number }, to: { x: number; y: number }): boolean {
  return Math.hypot(to.x - from.x, to.y - from.y) >= DRAG_PIXELS
}

// What the texts call the order
function nounOf(line: OrderLine): string {
  if (line.start) return "trail's start"
  if (line.managed) return 'trailing stop'
  return line.underlying && line.role === 'sl' ? 'underlying stop' : NAMES[line.role]
}

/** The LIVE confirmation's question. */
export function moveQuestion(line: OrderLine, price: number): string {
  return `Move the ${nounOf(line)} on ${line.name} from ${formatPrice(line.price)} to ${formatPrice(price)}?`
}

/**
 * The notice for a change the backend (or the model) rejected: the line is
 * back where it was. An Underlying stop's says from where and, when it was
 * sent, to what `price`.
 */
export function rejectionNotice(line: OrderLine, reason: string, price?: number): string {
  const from = line.underlying ? ` from ${formatPrice(line.price)}` : ''
  const to = line.underlying && price !== undefined ? ` to ${formatPrice(price)}` : ''
  return `Couldn't move the ${nounOf(line)} on ${line.name}${from}${to}: ${reason}`
}

/** The lines of each of the symbols' charts, one entry per distinct symbol. */
export function tickerLinesBySymbol(
  symbols: readonly string[],
  account: AccountMessage | null,
  trails: readonly TrailRow[] = NO_TRAILS,
): Map<string, OrderLine[]> {
  const bySymbol = new Map<string, OrderLine[]>()
  for (const symbol of symbols) {
    if (symbol !== '' && !bySymbol.has(symbol)) bySymbol.set(symbol, tickerLines(symbol, account, trails))
  }
  return bySymbol
}

/** Whether a chart draws its order lines: on a contract, or on a ticker's latest session (null: nothing shown yet, or a past one). */
export function linesDrawn(inContract: boolean, shown: { session: string | null } | null): boolean {
  return inContract || (shown !== null && shown.session === null)
}

/** The lines on screen: those of the charts that draw theirs, an order on several charts once (by line id). */
export function shownLinesOf(charts: readonly { lines: readonly OrderLine[]; drawn: boolean }[]): OrderLine[] {
  const seen = new Set<number>()
  const out: OrderLine[] = []
  for (const { lines, drawn } of charts) {
    if (!drawn) continue
    for (const line of lines) {
      if (seen.has(line.id)) continue
      seen.add(line.id)
      out.push(line)
    }
  }
  return out
}

/** A move in flight: the line, at the price it was dropped on, until the account shows it. */
export type PendingMove = { id: number; price: number }

/**
 * The moves still waiting (one per line, each its own): those whose line is
 * gone or already at the new price are over. The same array if none is.
 */
export function settle(pending: readonly PendingMove[], lines: readonly OrderLine[]): readonly PendingMove[] {
  const waiting = pending.filter((move) => {
    const line = lines.find((l) => l.id === move.id)
    return line !== undefined && line.price !== move.price
  })
  return waiting.length === pending.length ? pending : waiting
}

/** The moves with this one of its line in place of that line's last, if any: other lines' are kept. */
export function withMove(pending: readonly PendingMove[], move: PendingMove): PendingMove[] {
  return [...pending.filter((m) => m.id !== move.id), move]
}

/** The moves without that line's. */
export function withoutMove(pending: readonly PendingMove[], id: number): PendingMove[] {
  return pending.filter((m) => m.id !== id)
}

/**
 * The orders cancelling this line cancels (the X on its pill): the order
 * itself, or all of its Bracket's (IB cancels them together). Empty when the
 * order is gone.
 */
export function cancelRowsOf(line: OrderLine, account: AccountMessage | null): OrderRow[] {
  const orders = account?.available ? account.orders : []
  // A held option's target goes alone: only its own order is touched
  if (line.removesTarget) return orders.filter((order) => order.id === orderIdOf(line))
  return groupRowsOf(orderIdOf(line), orders)
}

/** Whether the X may be used: any order of the account but not while IB is out. */
export function cancellable(account: AccountMessage | null): boolean {
  return account !== null && account.available && !account.stale
}

/** A Bracket is always asked about; a single order only in LIVE. */
export function cancelNeedsAsk(rows: readonly OrderRow[], live: boolean): boolean {
  return rows.length > 1 || live
}
