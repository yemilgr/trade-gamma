// Protective orders from the chart (spec 37, ADR 0010): a stop, a take profit
// or a trailing stop for a whole holding, or a stop of an option at a price of
// its underlying (underlyingStop.ts), placed with a shortcut and a click.
// Pure: the bar that follows the cursor is chart/orderBarPrimitive.ts and the
// pointer is GexChart's. The backend decides (closing.py's `_check_protect`);
// this mirrors its side rule so the bar shows a refusal before the click.

import { formatPrice, onTickerChart, resendLine, underlyingStopsAt } from './account.ts'
import { pointsLabel } from './bracket.ts'
import { underlyingStopProblem, underlyingTargetProblem } from './openOrder.ts'
import type { Interval } from './interval.ts'
import { INDICES } from './launcher.ts'
import { START_PROBLEM, startPriceOf, FACTORY, typedValue, valueProblem, type TrailRequest, type TrailSettings } from './trail.ts'
import { exact, multiplierOf, onTick, tickAt } from './tick.ts'
import type { AccountMessage, PositionRow, TrailPreview } from './types.ts'

// An option's stop and take profit at a price of its underlying have the stop's
// and the take profit's shortcuts, on that ticker's chart (specs 73 and 76)
export type ProtectKind = 'stop' | 'take_profit' | 'trail' | 'underlying_stop' | 'underlying_target'

// What each kind is called in a sentence, and its pill's prefix
const NAMES: Record<ProtectKind, string> = {
  stop: 'stop',
  take_profit: 'take profit',
  trail: 'trailing stop',
  underlying_stop: 'underlying stop',
  underlying_target: 'take profit',
}
const named = (kind: ProtectKind) => `${kind === 'underlying_stop' ? 'an' : 'a'} ${NAMES[kind]}`
const PREFIXES: Record<ProtectKind, string> = { stop: 'STOP', take_profit: 'TP', trail: 'TRAIL', underlying_stop: 'SL', underlying_target: 'TP' }

/** A holding that can be protected, as the bar needs it. */
export type Protection = {
  // The holding's id (its conId), which the backend is addressed with
  id: number
  // What the texts call it: the symbol, or the option's name
  name: string
  // The signed quantity as shown: what the backend checks hasn't changed
  quantity: number
  long: boolean
  option: boolean
  index: boolean
  // A future's tick; none for the rest, whose own depends on the price
  tick?: number
  // A future's, for what the bar says a price is from the entry
  average?: number
  multiplier?: number
  // The market price per share or contract, null while unknown
  last: number | null
  // An option's stop at a price of its underlying (underlyingStop.ts): the price,
  // the side and the tick above are then the underlying's. `contract` is how many of
  // which (`5 × 400 C`) and `replaces` what it takes the place of
  underlying?: { symbol: string; contract: string; replaces: string[] }
  // A trail's (spec 74): its panel, while its shortcut is armed
  trail?: TrailSettings
  // What is typed as the price it starts at
  trailStart?: string
  // The armed trail's candles: those of the chart, unless another is chosen
  trailChart?: Interval
  trailInterval?: Interval | ''
}

/**
 * The holding as the bar needs it: null when there is nothing to protect
 * (no holding, a short option, a fractional quantity,
 * a future IB hasn't given the tick of). The market price is what
 * the holding's live P&L makes it, as the backend's `_last`; with none, its
 * market value per share or contract, which IB's portfolio refreshes slowly.
 */
export function protectionOf(held: PositionRow | undefined, name: string): Protection | null {
  if (held === undefined || held.qty === 0) return null
  const option = held.sec_type === 'OPT'
  if (option && held.qty < 0) return null
  if (!Number.isInteger(held.qty)) return null
  const future = held.sec_type === 'FUT'
  const multiplier = multiplierOf(held)
  if (multiplier === null || (future && !held.tick)) return null
  const size = held.qty * multiplier
  const marked = held.unrealized === null ? null : held.avg_price + held.unrealized / size
  // A future's tick can be finer than four decimals
  const live = marked === null ? null : future ? exact(marked) : Math.round(marked * 1e4) / 1e4
  const last = live !== null && live > 0 ? live : held.market_value === null ? null : Math.abs(held.market_value / size)
  return {
    id: held.id,
    name,
    quantity: held.qty,
    long: held.qty > 0,
    option,
    index: option && held.symbol in INDICES,
    ...(future && held.tick ? { tick: held.tick, average: held.avg_price, multiplier } : {}),
    last: last !== null && Number.isFinite(last) && last > 0 ? last : null,
  }
}

/** Why the shortcut can't arm, or null when it can. */
export function armRefusal(
  kind: ProtectKind,
  drawn: boolean,
  protection: Protection | null,
): string | null {
  if (!drawn) return `Open a contract chart or a ticker's latest session to place ${named(kind)}`
  if (protection === null) return `There is no holding here to place ${named(kind)} on`
  if (protection.last === null) return `${protection.underlying?.symbol ?? protection.name} has no market price yet`
  return null
}

/** The price a trail placed on the bar follows. */
export function sourceOf(protection: Protection): TrailRequest['source'] {
  if (protection.underlying) return 'underlying'
  return protection.option ? 'premium' : 'share'
}

/** The trailing distance a trail started at `price` trails by: on the coarser tick of that price and the market. */
export function trailDistance(price: number, protection: Protection): number {
  const last = protection.last ?? price
  const tick = Math.max(tickAt(price, protection), tickAt(last, protection))
  return Math.round(Math.round(Math.abs(last - price) / tick) * tick * 100) / 100
}

// How far behind the bar's label says the trail will keep
function trailBehind(typed: number | null, price: number, protection: Protection): string {
  const mode = protection.trail?.mode
  if (mode === 'atr' || mode === 'candles') {
    const value = typed ?? Number(FACTORY[mode])
    return mode === 'atr' ? `${value} ATR` : `${value} candles`
  }
  if (typed !== null && mode === '%') return `${typed}%`
  return formatPrice(typed ?? trailDistance(price, protection))
}

/** The bar at a raw price: snapped to the tick, whether it may be placed, and why not. */
export type Bar = {
  kind: ProtectKind
  price: number
  valid: boolean
  reason: string | null
  // The pill's text (`STOP 4.10`, `TRAIL 4.10 · 0.40`)
  label: string
}

/**
 * Where the bar is for a raw price. A stop (and where a trail starts) is on the
 * loss side of the market and a take profit on the profit side, a tick away at
 * least: below for a long's stop and above for its take profit, the other way
 * round for a short. A stop above the average price but below the market is
 * valid: it locks profit.
 */
export function barAt(kind: ProtectKind, raw: number, protection: Protection): Bar {
  const price = Math.max(onTick(raw, protection), tickAt(raw, protection))
  // A trail on an underlying is a trail's bar, with what an Underlying stop's says
  const on = protection.underlying
  if (on && !(kind === 'trail' && protection.trail))
    return underlyingBarAt(kind === 'underlying_target' ? kind : 'underlying_stop', price, protection, on)
  const typed = kind === 'trail' && protection.trail ? typedValue(protection.trail) : null
  const behind = trailBehind(typed, price, protection)
  const label =
    kind === 'trail'
      ? `${PREFIXES[kind]} ${formatPrice(price)} · ${behind}${on ? contractAndReplaced(on) : ''}`
      : `${PREFIXES[kind]} ${priceText(kind, price, protection)}`
  if (Number.isNaN(typed))
    return { kind, price, valid: false, reason: valueProblem(protection.trail!.mode), label: `${PREFIXES[kind]} ${formatPrice(price)}` }
  const last = protection.last
  if (last === null) return { kind, price, valid: false, reason: `${protection.name} has no market price yet`, label }
  if (kind === 'trail' && protection.trail && Number.isNaN(startPriceOf(protection.trail, protection.trailStart ?? '', price, last)))
    return { kind, price, valid: false, reason: START_PROBLEM, label }
  if (on) {
    const reason = underlyingStopProblem(on.symbol, price, last, !protection.long)
    return { kind, price, valid: reason === null, reason, label }
  }
  const below = protection.long === (kind !== 'take_profit')
  // Rounded as the backend does: 100.0 / 0.01 is not whole in floats
  const gap = Math.round(((price - last) / tickAt(price, protection)) * 1e6) / 1e6
  const reason =
    below && gap > -1
      ? `A ${NAMES[kind]} must be below the market (${formatPrice(last)})`
      : !below && gap < 1
        ? `A ${NAMES[kind]} must be above the market (${formatPrice(last)})`
        : null
  return { kind, price, valid: reason === null, reason, label }
}

// The price as the bar says it: a future's with its points and dollars from the entry, for the whole holding
function priceText(kind: ProtectKind, price: number, { tick, average, multiplier, long, quantity }: Protection): string {
  if (tick === undefined || average === undefined || multiplier === undefined || kind === 'trail') return formatPrice(price)
  const result = (price - average) * quantity * multiplier
  return pointsLabel(price, average, long, tick, result)
}

// An Underlying stop's, or its take profit's: judged against its underlying's price, in the backend's words
function underlyingBarAt(
  kind: 'underlying_stop' | 'underlying_target',
  price: number,
  { last, long }: Protection,
  on: NonNullable<Protection['underlying']>,
): Bar {
  const label = `${PREFIXES[kind]} ${formatPrice(price)}${contractAndReplaced(on)}`
  const problem = kind === 'underlying_target' ? underlyingTargetProblem : underlyingStopProblem
  const reason = last === null ? `${on.symbol} has no market price yet` : problem(on.symbol, price, last, !long)
  return { kind, price, valid: reason === null, reason, label }
}

// What an Underlying stop's label ends with: its contract and what it replaces
function contractAndReplaced(on: NonNullable<Protection['underlying']>): string {
  const replaces = on.replaces.length > 0 ? ` · replaces ${listed(on.replaces)}` : ''
  return ` · ${on.contract}${replaces}`
}

function listed(names: readonly string[]): string {
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

/** What the backend is sent. */
export type ProtectRequest = { kind: ProtectKind; price: number; quantity: number }

/** The request a click at a bar makes, or null if the bar can't be placed. */
export function requestOf(bar: Bar, protection: Protection): ProtectRequest | null {
  return bar.valid ? { kind: bar.kind, price: bar.price, quantity: protection.quantity } : null
}

/** The notice for a click the model refuses. */
export function refusalNotice(bar: Bar, protection: Protection): string {
  return `Couldn't place the ${NAMES[bar.kind]} on ${protection.name}: ${bar.reason ?? 'not valid'}`
}

/** What the one-shot bar says it is doing, for the arming notice. */
export function armedHint(kind: ProtectKind): string {
  return `Click to place ${named(kind)}: Esc cancels`
}

/** Whether pressing the same kind's shortcut again cancels it (else it switches kind); one on an underlying has its kind's. */
export function nextArmed(current: ProtectKind | null, pressed: ProtectKind): ProtectKind | null {
  const shortcut = current === 'underlying_stop' ? 'stop' : current === 'underlying_target' ? 'take_profit' : current
  return shortcut === pressed ? null : pressed
}

/**
 * The holding a chart can protect: the contract's when it shows one, else the
 * shares of its ticker, or a continuous future's followed month (`onTickerChart`).
 */
export function holdingOf(
  account: AccountMessage | null,
  contract: { conId: number } | null,
  symbol: string,
): PositionRow | undefined {
  if (!account?.available) return undefined
  if (contract !== null) return account.positions.find((p) => p.id === contract.conId)
  return account.positions.find((p) => onTickerChart(p, symbol))
}

/** The LIVE confirmation's question. */
export function protectQuestion(request: ProtectRequest, protection: Protection): string {
  const at = protection.underlying ? `${protection.underlying.symbol} ` : ''
  return `Place ${named(request.kind)} on ${protection.name} at ${at}${formatPrice(request.price)}?`
}

/** The confirm button's text. */
export function protectConfirm(kind: ProtectKind): string {
  return `Place ${NAMES[kind]}`
}

// `below`: whether the stop is under the price followed; by default a long holding's is
type TrailHow = Pick<TrailRequest, 'mode' | 'move' | 'interval'> & { source?: TrailRequest['source']; below?: boolean }

/** What the order will do with the holding's other orders, from the preview; a trail's as `how` it trails. */
export function protectDetail(
  preview: TrailPreview,
  kind: ProtectKind,
  how: TrailHow = { mode: '$', move: 'live', interval: '5m' },
): string {
  const resent = resendLine(preview.resends)
  // A trail is placed as a stop is, which the app then moves
  const placed = how.source === 'underlying' ? 'underlying_stop' : 'stop'
  const action = actionDetail(preview, kind === 'trail' ? placed : kind)
  return [action, resent, preview.note, kind === 'trail' && trailDetail(preview, how)].filter(Boolean).join('. ')
}

function trailDetail(preview: TrailPreview, how: TrailHow): string {
  const { distance, start_price } = preview
  const from = start_price == null ? '' : ` once it reaches ${formatPrice(start_price)}`
  const what = trailsBy(preview, how, distance)
  const trails = what === null ? '' : `Trails ${what}${from}. `
  return `${trails}The app will then move this stop by itself, only in your favor`
}

// What the trail keeps its stop behind
function trailsBy({ value, quantity }: TrailPreview, how: TrailHow, distance: number | null): string | null {
  const { mode, move, interval, below = quantity > 0 } = how
  const price = move === 'close' ? `each ${interval} candle's close` : 'the price'
  if (mode === 'candles')
    return value == null ? null : `the ${below ? 'low' : 'high'} of the last ${value} closed ${interval} candles`
  if (mode === 'atr') {
    if (value == null) return null
    const now = distance === null ? '' : ` (${formatPrice(distance)})`
    return `${value}× the ${interval} candle ATR${now} behind ${price}`
  }
  const behind = mode === '%' && value != null ? `${value}%` : distance === null ? null : formatPrice(distance)
  return behind === null ? null : `${behind} behind ${price}`
}

// IB takes no condition more in a live order (spec 76)
const RESENT = 'The order is cancelled and sent again, so for a moment there is none'

function actionDetail(preview: TrailPreview, kind: ProtectKind): string {
  const held = Math.abs(preview.quantity)
  const all =
    preview.size !== undefined && preview.size < held
      ? `for ${preview.size} of ${held}`
      : 'for the whole holding'
  if (kind === 'underlying_target') {
    const price = formatPrice(preview.price)
    const short = preview.uncovered ? `; ${preview.uncovered} of ${held} are not covered by it` : ''
    if (preview.action === 'move') return `Moves the take profit on the underlying to ${price}${short}`
    if (preview.action === 'add') return `Adds a take profit at ${price} to the underlying stop${short}. ${RESENT}`
    const cancels = [...new Set(preview.cancels ?? [])]
    const at = `a take profit on the underlying at ${price} ${all}`
    return cancels.length > 0 ? `Replaces its ${listed(cancels)} with ${at}` : `Creates ${at}`
  }
  if (kind === 'underlying_stop') {
    const at = `underlying stop${preview.action === 'move' ? ' to' : ' at'} ${formatPrice(preview.price)}`
    if (preview.action === 'add')
      return `Adds an ${at} to the take profit on the underlying${preview.uncovered ? `; ${preview.uncovered} of ${held} are not covered by it` : ''}. ${RESENT}`
    if (preview.action === 'move')
      return `Moves the ${at}${preview.uncovered ? `; ${preview.uncovered} of ${held} are not covered by it` : ''}`
    const cancels = [...new Set(preview.cancels ?? [])]
    const targets = preview.drops_targets ?? []
    const without = targets.length > 0 ? `, without the target at ${targets.map(formatPrice).join(' and ')}` : ''
    return cancels.length > 0
      ? `Replaces its ${listed(cancels)} with an ${at} ${all}${without}`
      : `Creates an ${at} ${all}`
  }
  const underlying = preview.replaces_underlying ?? []
  const onUnderlying = underlying.length > 0 || (preview.drops_targets?.length ?? 0) > 0
  // Said only when there is one: with none of either, the backend replaces one of its own kind
  const own = preview.replaces !== null || !onUnderlying
  const replaced = (its: string) =>
    [own && its, onUnderlying && `the ${underlyingStopsAt(underlying, preview.drops_targets)}`].filter(Boolean).join(' and ')
  if (preview.action === 'move') return `Moves the ${NAMES[kind]} to ${formatPrice(preview.price)}`
  if (preview.action === 'replace') {
    const its = preview.replaces === 'trail' ? 'its trailing stop' : 'its stop'
    return `Replaces ${replaced(its)} with a stop at ${formatPrice(preview.price)}`
  }
  return `Creates a ${NAMES[kind]} at ${formatPrice(preview.price)} ${all}`
}

/** The notice for an order the backend (or IB) refused. */
export function failureNotice(kind: ProtectKind, protection: Protection, reason: string): string {
  return `Couldn't place the ${NAMES[kind]} on ${protection.name}: ${reason}`
}
