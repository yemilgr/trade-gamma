// The pending Bracket (spec 55, ADR 0022): the legs a holding lacks, previewed
// on its chart and sent with Transmit. Nothing of it exists at IB: it lives in
// the page, and there is one at a time (starting another replaces it). Pure:
// the lines, the bar and the mouse are the chart's.

import { formatPrice, instrumentName, resentNames, underlyingStopsAt } from './account.ts'
import {
  DEFAULTS,
  distanceOf,
  formatPercent,
  formatResult,
  legRefusal,
  legResult,
  percentOf,
  snap,
  type Context,
  type Distances,
  type LegKind,
  type Remembered,
  distancesKey,
  pointsLabel,
} from './bracket.ts'
import { INDICES } from './launcher.ts'
import { protectionOf, type ProtectRequest } from './protectiveOrders.ts'
import { multiplierOf, onTick as snapped, tickAt } from './tick.ts'
import type { AccountMessage, BracketPreview, OrderRow, PositionRow, ProtectPreview } from './types.ts'

// A pending thing's legs, the stop first, as a pending Open has them too
export const KINDS: readonly LegKind[] = ['stop', 'take_profit']
export const NAMES: Record<LegKind, string> = { stop: 'stop', take_profit: 'take profit' }
export const PREFIXES: Record<LegKind, string> = { stop: 'SL', take_profit: 'TP' }
const BOTH_ON = 'It already has a stop and a take profit: drag their lines'
const BESIDE_UNDERLYING =
  'It has an Underlying stop, and IB would hold a take profit beside it back for margin: place a stop first, which replaces it'
const BESIDE_UNDERLYING_TARGET =
  'It has a take profit on its underlying, and IB would hold a second one back for margin: place a stop first, which replaces it'
const NOT_CONNECTED = 'IB is not connected'
/** A LIVE confirmation takes no second click sooner than this, so a double click doesn't send. */
export const CONFIRM_AFTER_MS = 500
/** Nor one this late: it has expired. */
export const CONFIRM_FOR_MS = 5000

export type PendingBracket = {
  // The holding's id (its conId), which the backend is addressed with
  id: number
  symbol: string
  // What the texts call it: the symbol, or the option's name
  name: string
  // The signed holding it was made for: what the backend checks hasn't changed
  quantity: number
  option: boolean
  // An index's option, whose tick is a nickel from $3
  index: boolean
  // A future's tick and what a point of it is worth
  tick?: number
  multiplier?: number
  average: number
  // The market price per share or contract
  last: number
  // The pending legs' prices
  legs: Partial<Record<LegKind, number>>
  // The live orders the holding has, which no pending leg repeats
  existing: Existing
  // The underlying's prices of its Underlying stops, which a stop sent replaces (spec 69)
  underlying: number[]
  // And those of their targets, which go with them (spec 75)
  targets: number[]
  // What the backend said of a leg sent beside an order the holding has
  pairing: Pairing | null
  // LIVE: when Transmit was clicked once and now waits for the second, else null
  confirming: number | null
  // Transmit is in flight: nothing changes it
  sending: boolean
}

// The live orders of each leg the holding has
type Partner = { id: number; remaining: number }
type Existing = Record<LegKind, Partner[]>

// `size`: how many the new order is for; `resends`: the orders cancelled and
// sent again with it (ADR 0020). `key`: the leg and orders it was asked for
type Pairing = { key: string } & ({ size: number; resends: string[] } | { error: string })

function legOfOrder(type: string): LegKind | null {
  if (type === 'LMT') return 'take_profit'
  return type === 'STP' || type === 'STP LMT' || type === 'TRAIL' || type === 'TRAIL LIMIT' ? 'stop' : null
}

// The live orders that protect the holding, from any application: on the
// closing side, and not hanging from an order still resting (an Open not filled;
// of one filled in part the backend's preview says no to any leg)
export function protecting(position: PositionRow, orders: readonly OrderRow[]): OrderRow[] {
  const closing = position.qty > 0 ? 'SELL' : 'BUY'
  const held = orders.filter((order) => order.con_id === position.id)
  const resting = new Set(held.map((order) => order.order_id).filter((id) => id !== 0))
  return held.filter(
    (order) => order.side === closing && (order.parent_id === null || !resting.has(order.parent_id)),
  )
}

function existingLegs(position: PositionRow, orders: readonly OrderRow[]): Existing {
  const existing: Existing = { stop: [], take_profit: [] }
  for (const order of protecting(position, orders)) {
    const kind = legOfOrder(order.type)
    if (kind === null) continue
    existing[kind].push({ id: order.id, remaining: order.remaining ?? order.qty })
  }
  return existing
}

// The underlying's prices of the holding's Underlying stops. Not existing legs:
// a stop takes their place, and no take profit goes beside them (ADR 0028)
function underlyingStops(position: PositionRow, orders: readonly OrderRow[]): number[] {
  return protecting(position, orders).flatMap((order) => order.underlying_stop?.price ?? [])
}

function underlyingTargets(position: PositionRow, orders: readonly OrderRow[]): number[] {
  return protecting(position, orders).flatMap((order) => order.underlying_stop?.target ?? [])
}

// Why no take profit goes beside the orders on its underlying, by their prices; null with none
function besideUnderlying(stops: readonly number[], targets: readonly number[]): string | null {
  if (stops.length > 0) return BESIDE_UNDERLYING
  return targets.length > 0 ? BESIDE_UNDERLYING_TARGET : null
}

/**
 * The legs the holding has no live order for and can have: what the entry
 * line's TP and SL buttons offer. No take profit beside an Underlying stop.
 */
export function missingLegs(position: PositionRow, orders: readonly OrderRow[]): LegKind[] {
  const existing = existingLegs(position, orders)
  const alone = besideUnderlying(underlyingStops(position, orders), underlyingTargets(position, orders)) !== null
  return KINDS.filter((kind) => existing[kind].length === 0 && !(alone && kind === 'take_profit'))
}

/** Why the holding's Bracket button and menu entry are disabled, null if they aren't. */
export function bracketDisabled(position: PositionRow, orders: readonly OrderRow[]): string | null {
  if (position.sec_type === 'FUT' && position.followed !== true) {
    const chart = position.underlying ?? position.symbol
    return position.followed === false ? `The chart of ${chart} follows another month` : `The front month of ${chart} is not known yet`
  }
  const beside = besideUnderlying(underlyingStops(position, orders), underlyingTargets(position, orders))
  if (beside !== null) return beside
  return missingLegs(position, orders).length === 0 ? BOTH_ON : null
}

// What bracket.ts measures a leg at a price against, its tick the one at that price
function context(pending: PendingBracket, price: number, size: number): Context {
  return {
    long: pending.quantity > 0,
    size,
    multiplier: pending.multiplier ?? (pending.option ? 100 : 1),
    average: pending.average,
    last: pending.last,
    tick: tickAt(price, pending),
    option: pending.option,
    future: pending.tick !== undefined,
  }
}

function refusalOf(pending: PendingBracket, kind: LegKind, price: number): string | null {
  return legRefusal(kind, price, context(pending, price, Math.abs(pending.quantity)))
}

// A price on the tick, one at least
function onTick(pending: PendingBracket, raw: number): number {
  return Math.max(snapped(raw, pending), tickAt(raw, pending))
}

// The nearest price on the leg's side of the market, a tick away at least
function byTheMarket(pending: PendingBracket, kind: LegKind): number {
  const below = pending.quantity > 0 === (kind === 'stop')
  const at = (tick: number) => {
    const steps = (pending.last + (below ? -tick : tick)) / tick
    const whole = below ? Math.floor(steps + 1e-6) : Math.ceil(steps - 1e-6)
    return Math.max(snap(whole * tick, tick), tick)
  }
  const near = at(tickAt(pending.last, pending))
  // Past $3 an index option's tick is the new price's, which may be coarser
  return refusalOf(pending, kind, near) === null ? near : at(tickAt(near, pending))
}

// Where a leg starts: its distance in percent from the average price, or by
// the market if the market is past that
function startingPrice(pending: PendingBracket, kind: LegKind, distances: Remembered): number {
  const distance = distances[distancesKey(pending.option, pending.tick !== undefined)][kind] / 100
  const gain = kind === 'stop' ? -distance : distance
  const price = onTick(pending, pending.average * (1 + (pending.quantity > 0 ? gain : -gain)))
  return refusalOf(pending, kind, price) === null ? price : byTheMarket(pending, kind)
}

export type Opened =
  | { pending: PendingBracket; refusal: null }
  | { pending: null; refusal: string }

const refuse = (refusal: string): Opened => ({ pending: null, refusal })

// A pending Bracket of the holding with no leg yet, or why it can have none
function emptyPending(
  position: PositionRow,
  orders: readonly OrderRow[],
  average: number,
  last: number,
): Opened {
  const option = position.sec_type === 'OPT'
  if (option && position.qty < 0) return refuse('Only long options are protected')
  if (!Number.isInteger(position.qty)) return refuse('Only whole shares or contracts are protected')
  const multiplier = multiplierOf(position)
  if (position.sec_type === 'FUT' && (multiplier === null || !position.tick)) return refuse('IB has not given its tick yet')
  const name = instrumentName(position)
  if (!(last > 0)) return refuse(`${name} has no market price yet`)
  const pending: PendingBracket = {
    id: position.id,
    // The ticker whose chart shows it: a future's is its continuous future
    symbol: position.sec_type === 'FUT' ? (position.underlying ?? position.symbol) : position.symbol,
    name,
    quantity: position.qty,
    option,
    index: option && position.symbol in INDICES,
    ...(position.sec_type === 'FUT' && multiplier && position.tick ? { tick: position.tick, multiplier } : {}),
    average,
    last,
    legs: {},
    existing: existingLegs(position, orders),
    underlying: underlyingStops(position, orders),
    targets: underlyingTargets(position, orders),
    pairing: null,
    confirming: null,
    sending: false,
  }
  return { pending, refusal: null }
}

export type Opening = {
  position: PositionRow
  // The backend's `GET /api/bracket/{id}`
  preview: BracketPreview
  // The account's live orders
  orders: readonly OrderRow[]
  // The distances kept (`loadRemembered()`)
  distances: Remembered
  // The legs asked for, both if not said (the entry line's TP and SL ask for one)
  kinds?: readonly LegKind[]
}

/** A pending Bracket for the holding, with the legs asked for that it lacks; or why there is none. */
export function openPending({ position, preview, orders, distances, kinds = KINDS }: Opening): Opened {
  // A stop alone may go where a Bracket can't: in the place of an Underlying stop
  const stopAlone = !kinds.includes('take_profit')
  if (!preview.eligible && !(stopAlone && preview.stop_eligible)) {
    return refuse(preview.reason ?? 'This holding can’t be protected')
  }
  const empty = emptyPending(position, orders, preview.average, preview.last)
  if (empty.pending === null) return empty
  const { pending } = empty
  const beside = besideUnderlying(pending.underlying, pending.targets)
  if (!stopAlone && beside !== null) return refuse(beside)
  // The preview and the account may be a moment apart: either one having a leg counts
  const lacking = missingLegs(position, orders).filter(
    (kind) => preview[kind] === null && !(kind === 'stop' && preview.trailing),
  )
  if (lacking.length === 0) return refuse(BOTH_ON)
  const wanted = lacking.filter((kind) => kinds.includes(kind))
  if (wanted.length === 0) return refuse(`It already has a ${NAMES[kinds[0]]}: drag its line`)
  for (const kind of wanted) pending.legs[kind] = startingPrice(pending, kind, distances)
  return empty
}

/** The legs asked for of a holding: where each was dropped, null for the distance kept. */
export type AskedLegs = Partial<Record<LegKind, number | null>>

/** `openPending` for the legs the entry line's TP and SL asked for, each where it was dropped. */
export function openAsked(opening: Omit<Opening, 'kinds'>, legs: AskedLegs): Opened {
  const kinds = KINDS.filter((kind) => legs[kind] !== undefined)
  const opened = openPending({ ...opening, kinds })
  if (opened.pending === null) return opened
  let pending = opened.pending
  for (const kind of kinds) {
    const raw = legs[kind]
    if (typeof raw === 'number') pending = dragLeg(pending, kind, raw)
  }
  return { pending, refusal: null }
}

/**
 * `openAsked` once the backend's preview came, for the holding of the row as
 * the account has it by then.
 */
export function openOnAccount(
  row: PositionRow,
  preview: BracketPreview,
  account: AccountMessage | null,
  distances: Remembered,
  legs: AskedLegs,
): Opened & { position?: PositionRow } {
  if (!account?.available || account.stale) return refuse(NOT_CONNECTED)
  const position = account.positions.find((held) => held.id === row.id)
  if (!position) return refuse('it is no longer held')
  return { ...openAsked({ position, preview, orders: account.orders, distances }, legs), position }
}

type Asked = { id: number; chart: number | null; legs: AskedLegs }

/**
 * The `GET /api/bracket/{id}` asked for and not answered yet. Only its answer
 * acts, and not once the user has moved on: another ask, `drop` (Escape, the
 * pending Bracket worked on) or `see` with another active chart or instrument.
 */
export class BracketAsks {
  private current: Asked | null = null
  private seen = ''

  /** A new ask; for the same holding, its legs add to the unanswered one's (TP then SL). */
  ask(id: number, chart: number | null, legs: AskedLegs): Asked {
    const before = this.current?.id === id ? this.current.legs : {}
    this.current = { id, chart, legs: { ...before, ...legs } }
    return this.current
  }

  /** Whether this ask's answer counts, which it does once. */
  take(asked: Asked): boolean {
    if (asked !== this.current) return false
    this.current = null
    return true
  }

  drop() {
    this.current = null
  }

  /** The active chart and its instrument, told on each change. */
  see(where: string) {
    if (where !== this.seen) this.current = null
    this.seen = where
  }
}

/**
 * The legs the entry line's TP and SL buttons offer: those the holding has no
 * live order for, nor pending. None while its Bracket is being sent.
 */
export function entryKinds(
  position: PositionRow,
  orders: readonly OrderRow[],
  pending: PendingBracket | null,
): LegKind[] {
  const missing = missingLegs(position, orders)
  if (pending?.id !== position.id) return missing
  return pending.sending ? [] : missing.filter((kind) => pending.legs[kind] === undefined)
}

/**
 * What is drawn while TP or SL is dragged to a price: the holding's pending
 * Bracket with the leg there, else a new one as the account has the holding
 * (the backend's preview comes on release); null where there can be none.
 */
export function draggedLeg(
  position: PositionRow,
  orders: readonly OrderRow[],
  pending: PendingBracket | null,
  kind: LegKind,
  raw: number,
): PendingBracket | null {
  // The price is the pointer's, so no distance kept is used
  if (pending?.id === position.id) return addLeg(pending, kind, DEFAULTS, raw)
  if (!missingLegs(position, orders).includes(kind)) return null
  const last = protectionOf(position, '')?.last ?? 0
  const opened = emptyPending(position, orders, position.avg_price, last).pending
  return opened && addLeg(opened, kind, DEFAULTS, raw)
}

// The user's change of the legs: LIVE asks again, and a preview that failed is asked again
function edited(pending: PendingBracket, legs: PendingBracket['legs']): PendingBracket {
  const failed = pending.pairing !== null && 'error' in pending.pairing
  return { ...pending, legs, confirming: null, pairing: failed ? null : pending.pairing }
}

/** The leg at a raw price, snapped to the tick; wherever it is, even on the wrong side of the market. */
export function dragLeg(pending: PendingBracket, kind: LegKind, raw: number): PendingBracket {
  if (pending.sending || pending.legs[kind] === undefined) return pending
  const price = onTick(pending, raw)
  if (price === pending.legs[kind]) return pending
  return edited(pending, { ...pending.legs, [kind]: price })
}

/** Adds a leg the holding lacks: where it is dropped (`raw`), else at the distance kept. */
export function addLeg(
  pending: PendingBracket,
  kind: LegKind,
  distances: Remembered,
  raw?: number,
): PendingBracket {
  if (pending.sending || pending.legs[kind] !== undefined || pending.existing[kind].length > 0) return pending
  if (kind === 'take_profit' && besideUnderlying(pending.underlying, pending.targets) !== null) return pending
  const price = raw === undefined ? startingPrice(pending, kind, distances) : onTick(pending, raw)
  return edited(pending, { ...pending.legs, [kind]: price })
}

/** The ✕ of a leg's line; null once no leg is left. */
export function removeLeg(pending: PendingBracket, kind: LegKind): PendingBracket | null {
  if (pending.sending) return pending
  const legs = { ...pending.legs }
  delete legs[kind]
  return Object.keys(legs).length === 0 ? null : edited(pending, legs)
}

// The pending legs, the stop first
function pendingKinds(pending: PendingBracket): LegKind[] {
  return KINDS.filter((kind) => pending.legs[kind] !== undefined)
}

// The leg and the orders it is sent beside, which its pairing is for; null
// with two legs (they cover the whole holding) or nothing to pair with
function pairingKey(pending: PendingBracket): string | null {
  const [kind, second] = pendingKinds(pending)
  if (kind === undefined || second !== undefined) return null
  const partners = pending.existing[kind === 'stop' ? 'take_profit' : 'stop']
  if (partners.length === 0) return null
  return `${kind}|${partners.map((partner) => `${partner.id}:${partner.remaining}`).join(',')}`
}

// The pairing, if it is still about the leg and orders there are now
function currentPairing(pending: PendingBracket): Pairing | null {
  return pending.pairing !== null && pending.pairing.key === pairingKey(pending) ? pending.pairing : null
}

function coveredBy(pending: PendingBracket): number | null {
  if (pairingKey(pending) === null) return Math.abs(pending.quantity)
  const pairing = currentPairing(pending)
  return pairing !== null && 'size' in pairing ? pairing.size : null
}

/** A pending leg as its line shows it. */
export type LegView = {
  kind: LegKind
  price: number
  // From the average price, signed as the price moved
  percent: number
  // The shares or contracts it would cover, null until the backend has said
  quantity: number | null
  // The dollars won (positive) or lost if it fills at the price, null while `quantity` is
  result: number | null
  // Why it is on the wrong side of the market (the line is red), null if it isn't
  refusal: string | null
  // `SL 95.00 · −5.0% · −$25`
  label: string
}

/** The pending lines to draw, the stop first. */
export function legViews(pending: PendingBracket): LegView[] {
  const quantity = coveredBy(pending)
  return pendingKinds(pending).map((kind) => {
    const price = pending.legs[kind]!
    const percent = percentOf(price, pending.average)
    const result = quantity === null ? null : legResult(price, context(pending, price, quantity))
    const { tick, average } = pending
    const label =
      tick !== undefined
        ? [`${PREFIXES[kind]} ${pointsLabel(price, average, pending.quantity > 0, tick, result)}`]
        : [`${PREFIXES[kind]} ${formatPrice(price)}`, formatPercent(percent)]
    if (tick === undefined && result !== null) label.push(formatResult(result))
    const refusal = refusalOf(pending, kind, price)
    return { kind, price, percent, quantity, result, refusal, label: label.join(' · ') }
  })
}

/** LIVE asks for the first click again. */
export function disarm(pending: PendingBracket): PendingBracket {
  return pending.confirming === null ? pending : { ...pending, confirming: null }
}

// A refusal heard is dropped, to be asked again: what it was about may have changed
function forgetRefusal(pending: PendingBracket): PendingBracket {
  return pending.pairing !== null && 'error' in pending.pairing ? { ...pending, pairing: null } : pending
}

/**
 * The pending Bracket after the account's news: its market price moved (a leg
 * left on the wrong side stays there, red), a leg that is now a live order
 * gone, and null (discarded) once the holding changes quantity or closes, or
 * no leg is left. The same object when nothing changed. An account that says
 * nothing, or is stale, only disarms LIVE and drops a refusal heard. Nothing
 * changes it while sending, when it shows orders that may yet be refused.
 */
export function syncPending(pending: PendingBracket, account: AccountMessage | null): PendingBracket | null {
  if (pending.sending) return pending
  if (!account?.available || account.stale) return forgetRefusal(disarm(pending))
  const held = account.positions.find((position) => position.id === pending.id)
  // A future that rolled: its chart follows another month now
  if (held === undefined || held.qty !== pending.quantity || (held.sec_type === 'FUT' && held.followed === false)) return null
  const last = protectionOf(held, pending.name)?.last ?? pending.last
  const existing = existingLegs(held, account.orders)
  const underlying = underlyingStops(held, account.orders)
  const targets = underlyingTargets(held, account.orders)
  const legs = { ...pending.legs }
  for (const kind of KINDS) if (existing[kind].length > 0) delete legs[kind]
  if (Object.keys(legs).length === 0) return null
  const same =
    JSON.stringify([existing, underlying, targets]) ===
    JSON.stringify([pending.existing, pending.underlying, pending.targets])
  if (same && last === pending.last) return pending
  const next = { ...pending, last, existing, underlying, targets, legs }
  const red = legViews(next).some((leg) => leg.refusal !== null)
  const synced = same && !red ? next : disarm(next)
  return last === pending.last ? synced : forgetRefusal(synced)
}

/** What a chart shows: its contract (null: a ticker's chart), ticker and session (null: the latest). */
export type ChartShown = {
  contract: { conId: number } | null
  symbol: string
  session: string | null
  // A contract chart whose candles failed to load
  failed?: boolean
  // A continuous future's chart: the month it follows and its tick, null until IB has said
  future?: ShownFuture | null
}

/** What a continuous future's chart knows of it: the month it follows and its tick. */
export type ShownFuture = { month: string; tick: number }

/** What a chart must show: the option's contract, or the shares' ticker. */
export type Instrument = Pick<PendingBracket, 'id' | 'symbol' | 'option'>

/**
 * Whether a chart still shows the pending Bracket's instrument (a change of
 * interval keeps it); once its chart doesn't, it is discarded.
 */
export function chartShows(pending: Instrument, shown: ChartShown): boolean {
  if (pending.option) return shown.contract?.conId === pending.id && !shown.failed
  return shown.contract === null && shown.symbol === pending.symbol && shown.session === null
}

/**
 * The chart a new pending Bracket goes on, of the layout's: the active one if
 * it shows the instrument already, else the first that does; null if none
 * does, and it is opened in the active one.
 */
export function chartFor(pending: PendingBracket, charts: readonly ChartShown[], active: number): number | null {
  if (charts[active] && chartShows(pending, charts[active])) return active
  const found = charts.findIndex((shown) => chartShows(pending, shown))
  return found >= 0 ? found : null
}

/** Whether the option's contract is on a chart that couldn't load it, which asking again wouldn't change. */
export function contractFailed(pending: PendingBracket, charts: readonly ChartShown[]): boolean {
  return pending.option && charts.some((shown) => shown.failed && shown.contract?.conId === pending.id)
}

/**
 * Whether a chart draws the pending Bracket now: on the instrument's candles
 * (`symbol`: the ticker they are of, null while loading) and only where it
 * draws its order lines.
 */
export function drawnOn(
  pending: Instrument,
  chart: { conId: number | null; symbol: string | null; linesShown: boolean },
): boolean {
  if (!chart.linesShown) return false
  if (pending.option) return chart.conId === pending.id
  return chart.conId === null && chart.symbol === pending.symbol
}

/** The pending Bracket and the chart (its index in the layout) it is on. */
export type PlacedBracket = {
  pending: PendingBracket
  chart: number
  // The chart has switched to the instrument it was asked to open
  arrived: boolean
  // What that chart showed when asked to, while it hasn't arrived
  from?: ChartShown
}

// Whether the chart doesn't show anything else yet than before it was asked to
// switch. Its contract goes at once, its ticker a moment later
function unmoved(from: ChartShown, shown: ChartShown): boolean {
  return (
    (shown.contract === null || shown.contract.conId === from.contract?.conId) &&
    shown.symbol === from.symbol &&
    shown.session === from.session
  )
}

/**
 * The pending Bracket after the account's news and what its chart shows now
 * (null: no longer in the layout): null once discarded, the same object when
 * nothing changed. Until the chart arrives at the instrument it may still show
 * what it did, and is discarded if it goes anywhere else. While sending nothing
 * changes it.
 */
export function settlePlaced(
  placed: PlacedBracket,
  account: AccountMessage | null,
  shown: ChartShown | null,
): PlacedBracket | null {
  if (placed.pending.sending) return placed
  const pending = syncPending(placed.pending, account)
  if (pending === null || shown === null) return null
  const arrived = arrivedOn(pending, placed, shown)
  if (arrived === null) return null
  return pending === placed.pending && arrived === placed.arrived ? placed : { ...placed, pending, arrived }
}

/**
 * Whether the chart something pending is placed on has arrived at its
 * instrument, null once it shows another: until it arrives it may still show
 * what it did when asked to switch.
 */
export function arrivedOn(
  instrument: Instrument,
  { arrived, from }: Pick<PlacedBracket, 'arrived' | 'from'>,
  shown: ChartShown,
): boolean | null {
  const shows = chartShows(instrument, shown)
  const waiting = !arrived && from !== undefined && unmoved(from, shown)
  return shows || waiting ? arrived || shows : null
}

// `price` and `last`: the leg's and the market's when it was asked for
export type PairingAsked = { key: string; id: number; kind: LegKind; price: number; last: number }

/**
 * The `GET /api/protect/{id}` to ask for (`fetchProtect(id, kind, price)`), for
 * how much a leg beside an order the holding has would cover and what is resent;
 * null when there is nothing to ask, or no account to ask about. Its answer goes
 * to `withPairing` with the `key`, or its failure to `pairingFailed` with all of it.
 */
export function pairingWanted(pending: PendingBracket, account: AccountMessage | null): PairingAsked | null {
  if (!account?.available || account.stale) return null
  const key = pairingKey(pending)
  if (key === null || currentPairing(pending) !== null) return null
  const kind = pendingKinds(pending)[0]
  return { key, id: pending.id, kind, price: pending.legs[kind]!, last: pending.last }
}

// An answer for a leg or orders there are no more is ignored, and the same one
// again changes nothing
function paired(pending: PendingBracket, pairing: Pairing): PendingBracket {
  if (pairing.key !== pairingKey(pending)) return pending
  if (JSON.stringify(pairing) === JSON.stringify(pending.pairing)) return pending
  return { ...pending, pairing, confirming: null }
}

export function withPairing(
  pending: PendingBracket,
  key: string,
  preview: Pick<ProtectPreview, 'size' | 'resends'>,
): PendingBracket {
  const size = preview.size ?? Math.abs(pending.quantity)
  return paired(pending, { key, size, resends: preview.resends ?? [] })
}

/** A refusal is about the price and the market it was asked with: after others, it is ignored. */
export function pairingFailed(pending: PendingBracket, asked: PairingAsked, reason: string): PendingBracket {
  if (pending.legs[asked.kind] !== asked.price || pending.last !== asked.last) return pending
  return paired(pending, { key: asked.key, error: reason })
}

/** The bar by the entry line: Transmit and ✕ (the ✕ and Escape do nothing while `sending`). */
export type TransmitBar = {
  // The Transmit button's text
  label: 'Transmit' | 'Confirm LIVE'
  disabled: boolean
  sending: boolean
  // Why Transmit is disabled, null while sending or when it isn't
  reason: string | null
  // What is resent with the new leg (`Resends the stop · 3 of 5`) and the Underlying stop it
  // replaces (`Replaces the underlying stop at 396.00`), null with neither
  note: string | null
}

function blockedBy(pending: PendingBracket, account: AccountMessage | null): string | null {
  if (!account?.available || account.stale) return NOT_CONNECTED
  const wrong = legViews(pending).find((leg) => leg.refusal !== null)
  if (wrong) return wrong.refusal
  const beside = besideUnderlying(pending.underlying, pending.targets)
  if (pending.legs.take_profit !== undefined && beside !== null) return beside
  if (pairingKey(pending) === null) return null
  const pairing = currentPairing(pending)
  if (pairing === null) return 'Checking…'
  return 'error' in pairing ? pairing.error : null
}

function resendNote(pending: PendingBracket): string | null {
  const pairing = currentPairing(pending)
  if (pairing === null || 'error' in pairing || pairing.resends.length === 0) return null
  const held = Math.abs(pending.quantity)
  const count = pairing.size < held ? ` · ${pairing.size} of ${held}` : ''
  return `Resends the ${resentNames(pairing.resends)}${count}`
}

function noteOf(pending: PendingBracket): string | null {
  const replaces = pending.legs.stop !== undefined && besideUnderlying(pending.underlying, pending.targets) !== null
  const notes = [replaces && `Replaces the ${underlyingStopsAt(pending.underlying, pending.targets)}`, resendNote(pending)]
  return notes.filter(Boolean).join(' · ') || null
}

export function transmitBar(pending: PendingBracket, account: AccountMessage | null): TransmitBar {
  const reason = pending.sending ? null : blockedBy(pending, account)
  return {
    label: pending.confirming === null ? 'Transmit' : 'Confirm LIVE',
    disabled: pending.sending || reason !== null,
    sending: pending.sending,
    reason,
    note: noteOf(pending),
  }
}

/** The request Transmit makes: `placeBracket(id, body)` or `protect(id, body)`. */
export type Transmission =
  | { to: 'bracket'; id: number; body: { stop: number; take_profit: number; quantity: number } }
  | { to: 'protect'; id: number; body: ProtectRequest }

// Two legs take the Bracket path; one the protective order's, which pairs it
// with the order the holding has (the Bracket path would ask for both legs)
function transmission(pending: PendingBracket): Transmission {
  const { id, quantity, legs } = pending
  const { stop, take_profit } = legs
  if (stop !== undefined && take_profit !== undefined) {
    return { to: 'bracket', id, body: { stop, take_profit, quantity } }
  }
  const kind = pendingKinds(pending)[0]
  return { to: 'protect', id, body: { kind, price: legs[kind]!, quantity } }
}

/**
 * A click on Transmit: when (ms) and the event's `detail`, 2 or more for a
 * double click. `confirmed`: from the shortcut, which LIVE sends on at once (ADR 0035).
 */
export type Click = { at: number; detail: number; confirmed?: true }

export type Transmitted = { pending: PendingBracket } & (
  | { send: null; keep: null }
  // `keep`: the distances to remember (`rememberDistances(pending.option, keep)`)
  | { send: Transmission; keep: Partial<Distances> }
)

/**
 * What a click on a LIVE confirmation does, `confirming` being when it was
 * clicked first (null: not yet): ask for another, ignore it or send.
 */
export function liveClick(confirming: number | null, at: number): 'arm' | 'wait' | 'send' {
  const since = confirming === null ? null : at - confirming
  if (since === null || since >= CONFIRM_FOR_MS) return 'arm'
  return since < CONFIRM_AFTER_MS ? 'wait' : 'send'
}

/**
 * A click on Transmit: the Bracket as it is after it, and the request to send
 * now, if any. PAPER sends on it; LIVE on a second one, deliberate (not a double
 * click, nor right after the first) and before the confirmation expires, or on
 * one `confirmed`. Once
 * there is a `send`, success discards the Bracket and a refusal goes to
 * `sendFailed`.
 */
export function transmit(
  pending: PendingBracket,
  account: AccountMessage | null,
  mode: 'paper' | 'live',
  { at, detail, confirmed }: Click,
): Transmitted {
  const nothing = (after: PendingBracket): Transmitted => ({ pending: after, send: null, keep: null })
  if (detail > 1 || transmitBar(pending, account).disabled) return nothing(pending)
  if (mode === 'live' && !confirmed) {
    const click = liveClick(pending.confirming, at)
    if (click === 'arm') return nothing({ ...pending, confirming: at })
    if (click === 'wait') return nothing(pending)
  }
  const sending = { ...pending, confirming: null, sending: true }
  return { pending: sending, send: transmission(pending), keep: distancesOf(pending) }
}

/**
 * The Bracket after the backend or IB refused it: still there to try again,
 * without a leg that did get placed (the stop, when the take profit was then
 * refused), as the account says now or later.
 */
export function sendFailed(pending: PendingBracket, account: AccountMessage | null): PendingBracket | null {
  return syncPending({ ...pending, sending: false }, account)
}

// The legs' distances to keep for the next one. A stop that locks profit has
// none, so the one kept stays
function distancesOf(pending: PendingBracket): Partial<Distances> {
  const distances: Partial<Distances> = {}
  for (const kind of pendingKinds(pending)) {
    const price = pending.legs[kind]!
    const distance = distanceOf(kind, price, context(pending, price, Math.abs(pending.quantity)))
    if (distance > 0) distances[kind] = distance
  }
  return distances
}

/** The notice for a Transmit that was refused. */
export function failureNotice(pending: PendingBracket, reason: string): string {
  const [kind, second] = pendingKinds(pending)
  const what = second === undefined ? NAMES[kind] : 'Bracket'
  return `Couldn't place the ${what} on ${pending.name}: ${reason}`
}

/** The notice for a holding no pending Bracket can be made for. */
export function openRefusalNotice(name: string, reason: string): string {
  return `Couldn't create a Bracket on ${name}: ${reason}`
}
