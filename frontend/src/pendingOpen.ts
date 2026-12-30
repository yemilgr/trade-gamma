// The pending Open (spec 67): an Open of shares, of an index future (spec 72), or of
// options on their underlying's chart (spec 79), adjusted on its chart and sent with Transmit. Nothing of it exists at IB, there is one thing pending at a
// time, and it sizes and refuses as the Open dialog does (openOrder.ts). Pure:
// the lines, the bar and the mouse are the chart's.

import { formatPrice } from './account.ts'
import {
  distancesKey,
  formatPercent,
  formatResult,
  legResult,
  percentOf,
  pointsLabel,
  snap,
  type Distances,
  type LegKind,
  type Remembered,
} from './bracket.ts'
import type { Position } from './drawings.ts'
import { isContinuous } from './futures.ts'
import {
  describeBidAsk,
  describeCap,
  CLOSED_WARNING,
  describeContract,
  drawnRequest,
  describeIv,
  describeLossAtStop,
  describeMargin,
  describeMonth,
  describeOverRisk,
  describeRisk,
  describeSession,
  formatDollars,
  liveProblem,
  openTitle,
  repriced,
  withLiveOption,
  withLivePrice,
  type EntryQuote,
  type OpenPreview,
  type OpenRequest,
  type Side,
} from './openOrder.ts'
import type { Session } from './marketStatus.ts'
import { arrivedOn, KINDS, liveClick, NAMES, PREFIXES, type ChartShown, type Click, type Instrument } from './pendingBracket.ts'
import type { Values } from './settings.ts'
import type { AccountMessage, ChainQuotesMessage } from './types.ts'

const TICK = 0.01
const CHECKING = 'Checking…'
/** How long after an answer the preview is asked for again: the account, the Risk and the session move on. */
export const PREVIEW_EVERY_MS = 10_000

export type PendingOpen = {
  symbol: string
  side: Side
  // The live entry (ask for a long, bid for a short; of options, the underlying's last), null until quoted
  price: number | null
  // The shares typed on the chart, null for the automatic quantity (the Risk's or the Budget's)
  quantity: number | null
  // The prices typed by dragging or adding; a leg with none is where the settings put it
  typed: Partial<Record<LegKind, number>>
  // The backend's last preview, and the request it answered
  preview: OpenPreview | null
  answered: string | null
  // Why the backend refused that request, null if it took it
  refusal: string | null
  // What the preview is asked under besides the request (the settings, the market's session…):
  // when it changes, the answer there is no longer counts
  basis: string
  // The legs the user added, which the settings don't give: those can be removed
  added: Partial<Record<LegKind, boolean>>
  // The stop is still to be added, at the first price
  needsStop: boolean
  // A future's: the month its chart follows and its tick, null until the chart has said
  month: string | null
  tick: number | null
  // The distances kept of a Bracket (`loadRemembered()`)
  distances: Remembered
  // LIVE: when Transmit was clicked once and now waits for the second, else null
  confirming: number | null
  // Transmit is in flight: nothing changes it
  sending: boolean
  // Why a Transmit was refused though its entry filled, or may still: it isn't sent again
  sent: string | null
  // One of a drawn position (spec 75): it waits at IB for the drawing's entry, and `typed` holds its
  // stop and target. None of its lines is moved here: the drawing is
  drawn?: { id: string; entry: number }
  // With options: a call of a long, a put of a short. Its prices are the underlying's
  option?: 'call' | 'put'
  // The live quote of an option's contract, but for a drawn entry's, whose premium is an estimate
  premium?: Premium | null
}

/** What an option's contract is quoted at now: the middle, and its delta. */
export type Premium = { con_id: number; mid: number | null; delta: number | null }

// What the bar says of a drawn entry, which IB holds until its price
const WAITING_NAMES: Partial<Record<OpenPreview['order_type'], string>> = {
  LMT: 'Limit',
  STP: 'Stop',
  'STP LMT': 'Stop limit',
}

export type NewOpen = {
  symbol: string
  side: Side
  // It can't go without a stop and the settings give none: it starts with one added
  needsStop: boolean
  distances: Remembered
  // The position it is entered from
  drawn?: Pick<Position, 'id' | 'entry' | 'stop' | 'target'>
  // With options: a call of a long, a put of a short
  option?: boolean
}

export function newPendingOpen({ symbol, side, needsStop, distances, drawn, option }: NewOpen): PendingOpen {
  return {
    symbol,
    side,
    price: null,
    quantity: null,
    typed: drawn ? legsOf(drawn) : {},
    ...(drawn ? { drawn: { id: drawn.id, entry: drawn.entry } } : {}),
    ...(option ? { option: side === 'long' ? ('call' as const) : ('put' as const) } : {}),
    preview: null,
    answered: null,
    refusal: null,
    basis: '',
    added: {},
    needsStop,
    month: null,
    tick: null,
    distances,
    confirming: null,
    sending: false,
    sent: null,
  }
}

// What its prices snap to: a cent for shares; a future's as the backend or its chart says, null until one has
function tickOf({ symbol, preview, tick }: PendingOpen): number | null {
  return isContinuous(symbol) ? (preview?.tick ?? tick) : TICK
}

const onItsTick = (price: number, tick: number) => Math.max(snap(price, tick), tick)

// Where it goes in: the live price, or the drawing's entry
function entryOf(pending: PendingOpen): number | null {
  const { drawn } = pending
  return drawn ? onItsTick(drawn.entry, tickOf(pending) ?? TICK) : pending.price
}

// The legs typed. A drawing's are wherever it has them, so they are put on the tick, as the backend does
function typedOf(pending: PendingOpen): PendingOpen['typed'] {
  const { typed, drawn } = pending
  const tick = tickOf(pending)
  if (!drawn || tick === null) return typed
  return Object.fromEntries(Object.entries(typed).map(([kind, price]) => [kind, onItsTick(price, tick)]))
}

/** A drawing's stop and target as the legs typed. */
export const legsOf = ({ stop, target }: Pick<Position, 'stop' | 'target'>) => ({ stop, take_profit: target })

/** Whether it buys an option now (spec 79): not one that waits for a drawn entry. */
export const buysOption = (pending: PendingOpen) => pending.option !== undefined && !pending.drawn

/** What it buys, as its title says: the call or put, else the side. */
export const kindOf = (pending: PendingOpen) => pending.option ?? pending.side

function requestFor(pending: PendingOpen): OpenRequest {
  const { symbol, side, quantity, month, drawn, option } = pending
  const typed = typedOf(pending)
  if (option && !drawn)
    return {
      symbol,
      side: 'long',
      option,
      quantity,
      ...(typed.stop === undefined ? {} : { underlying_stop: typed.stop }),
      ...(typed.take_profit === undefined ? {} : { underlying_target: typed.take_profit }),
    }
  if (option)
    return {
      symbol,
      side: 'long',
      option,
      quantity,
      ...drawnRequest({ id: drawn!.id, entry: entryOf(pending)!, stop: typed.stop!, target: typed.take_profit! }),
    }
  return {
    symbol,
    side,
    quantity,
    ...(month === null ? {} : { contract_month: month }),
    ...(drawn ? { entry_price: entryOf(pending)!, drawing_id: drawn.id } : {}),
    ...(typed.stop === undefined ? {} : { stop_price: typed.stop }),
    ...(typed.take_profit === undefined ? {} : { take_profit_price: typed.take_profit }),
  }
}

/**
 * The preview to ask for (`previewOpen`), its answer going to `withPreview` or
 * `previewFailed` with the request; null while there is nothing worth asking.
 */
export function previewWanted(pending: PendingOpen): OpenRequest | null {
  // A future's born stop waits for a price: with none, the backend is asked all the same, to say why
  const waiting = pending.needsStop && !(isContinuous(pending.symbol) && pending.price === null)
  if (waiting || openLegs(pending).some((leg) => leg.refusal !== null)) return null
  return requestFor(pending)
}

// Whether what was asked, under that basis, is still what would be sent
function isCurrent(pending: PendingOpen, asked: OpenRequest, basis: string): boolean {
  return basis === pending.basis && JSON.stringify(asked) === JSON.stringify(requestFor(pending))
}

// The quantity and the legs a Transmit would send, as shown. An option is bought at market: its
// contract is what counts, not the premium estimated for it, which moves with every answer
function sends(pending: PendingOpen): string {
  const live = livePreview(pending)
  if (pending.option)
    return JSON.stringify(live && [live.quantity, live.option?.con_id, live.entry_side, pending.typed])
  return JSON.stringify(live && [live.quantity, live.entry, live.entry_side, live.stop_loss, live.take_profit])
}

/** The backend's answer; one that changes the quantity or a leg asks LIVE for its first click again. */
export function withPreview(
  pending: PendingOpen,
  asked: OpenRequest,
  preview: OpenPreview,
  basis = pending.basis,
): PendingOpen {
  if (!isCurrent(pending, asked, basis)) return pending
  const next = { ...pending, preview, answered: JSON.stringify(asked), refusal: null }
  return next.confirming === null || sends(next) === sends(pending) ? next : { ...next, confirming: null }
}

/** The backend refused it: the last preview stays drawn, the reason in the bar. */
export function previewFailed(pending: PendingOpen, asked: OpenRequest, reason: string, basis = pending.basis): PendingOpen {
  if (!isCurrent(pending, asked, basis)) return pending
  return { ...pending, answered: JSON.stringify(asked), refusal: reason, confirming: null }
}

/**
 * Asks for the preview now and again `everyMs` after each answer, a refusal
 * too, which so is retried. Returns how to stop: nothing is heard after.
 */
export function pollPreview(
  ask: () => Promise<OpenPreview>,
  heard: (preview: OpenPreview) => void,
  failed: (failure: unknown) => void,
  everyMs = PREVIEW_EVERY_MS,
): () => void {
  let stopped = false
  let timer: ReturnType<typeof setTimeout>
  const run = () => {
    ask()
      .then(
        (preview) => {
          if (!stopped) heard(preview)
        },
        (failure: unknown) => {
          if (!stopped) failed(failure)
        },
      )
      .finally(() => {
        if (!stopped) timer = setTimeout(run, everyMs)
      })
  }
  run()
  return () => {
    stopped = true
    clearTimeout(timer)
  }
}

/**
 * The preview as it stands now: the legs typed and the live entry, sized and
 * priced as the dialog does; null before the backend has answered once.
 */
export function livePreview(pending: PendingOpen): OpenPreview | null {
  const { preview, quantity } = pending
  if (preview === null) return null
  if (buysOption(pending)) return liveOption(pending, preview)
  // A drawn option's entry is its premium, estimated by the backend: only a typed quantity changes it here
  if (pending.option) return quantity === null ? preview : sizedTo(preview, quantity)
  const typed = typedOf(pending)
  const target = typed.take_profit
  // Worked out again even at the previewed entry: a leg may have moved
  const worked = repriced(
    {
      ...preview,
      // A typed quantity is neither sized nor capped, before the backend has said so
      ...(quantity === null ? {} : { quantity, sized_by: 'typed' as const, cap: null }),
      stop_price: typed.stop ?? null,
      take_profit_price: target ?? null,
      take_profit_multiple: target === undefined ? preview.take_profit_multiple : null,
    },
    entryOf(pending) ?? preview.entry,
  )
  return target === undefined ? worked : { ...worked, take_profit: target }
}

// An option bought now: its premium, its delta and its underlying as they are, with the legs where they were put
function liveOption(pending: PendingOpen, preview: OpenPreview): OpenPreview {
  const { quantity, typed, price } = pending
  const premium = pending.premium?.con_id === preview.option?.con_id ? pending.premium : null
  const asked: OpenPreview = {
    ...preview,
    ...(quantity === null ? {} : { quantity, sized_by: 'typed' as const, cap: null }),
    underlying_stop: typed.stop ?? null,
    underlying_target: typed.take_profit ?? null,
  }
  return withLiveOption(withLivePrice(asked, premium?.mid ?? null), price, premium?.delta ?? null)
}

function sizedTo(preview: OpenPreview, quantity: number): OpenPreview {
  const cents = (dollars: number) => Math.round(dollars * 100) / 100
  const loss = preview.loss_per_contract
  return {
    ...preview,
    quantity,
    sized_by: 'typed',
    cap: null,
    cost: cents(quantity * preview.entry * 100),
    loss_at_stop: loss == null ? null : cents(quantity * loss),
  }
}

// The preview there is stays drawn, but Transmit waits for another
const outdated = (pending: PendingOpen): PendingOpen => ({ ...pending, answered: null, confirming: null })

const connected = (account: AccountMessage | null) => account !== null && account.available && !account.stale

/**
 * The pending Open after the live entry (null keeps the last one), the
 * account's news and what the preview is asked under (`basis`). With another
 * basis or IB lost the preview no longer counts: Transmit waits for a new one.
 * LIVE asks for its first click again then, and with a leg red.
 */
export function syncOpen(
  pending: PendingOpen,
  price: number | null,
  account: AccountMessage | null,
  basis = pending.basis,
): PendingOpen {
  if (pending.sending) return pending
  let next = price === null || price === pending.price ? pending : { ...pending, price }
  if (basis !== next.basis) next = outdated({ ...next, basis })
  if (!connected(account) && next.answered !== null) next = outdated(next)
  if (next.needsStop && next.price !== null && tickOf(next) !== null) {
    next = addLeg({ ...next, needsStop: false }, 'stop')
    // The settings' percents are of the premium: an option's take profit is born beside its stop
    if (buysOption(next)) next = addLeg(next, 'take_profit')
  }
  if (next.confirming === null) return next
  const red = openLegs(next).some((leg) => leg.refusal !== null)
  return connected(account) && !red ? next : { ...next, confirming: null }
}

/** A leg as its line shows it. */
export type OpenLeg = {
  kind: LegKind
  price: number
  // From the entry, signed as the price moved; null with no entry
  percent: number | null
  // The dollars won (positive) or lost for the quantity, null with none
  result: number | null
  // It was added, so its line has a ✕
  removable: boolean
  // Why it is on the wrong side of the entry (the line is red), null if it isn't
  refusal: string | null
  // `SL 95.00 · −5.0% · −$100`, a take profit's with its R multiple too
  label: string
}

// The stop loses and the take profit wins: neither goes at the entry or past it
function sideRefusal(pending: PendingOpen, kind: LegKind, price: number, entry: number): string | null {
  const below = (pending.side === 'long') === (kind === 'stop')
  if (below ? price < entry : price > entry) return null
  const name = NAMES[kind].replace(/^./, (first) => first.toUpperCase())
  return `${name} ${formatDollars(price)} must be ${below ? 'below' : 'above'} the entry ${formatDollars(entry)} for a ${kindOf(pending)}`
}

/** The lines of the legs, the stop first. */
export function openLegs(pending: PendingOpen): OpenLeg[] {
  const live = livePreview(pending)
  // An option's lines are the drawing's prices of the underlying; its preview's are of the premium
  const priced = pending.option ? null : live
  const entry = priced?.entry ?? entryOf(pending)
  const prices: Partial<Record<LegKind, number | null>> = priced
    ? { stop: priced.stop_loss, take_profit: priced.take_profit }
    : typedOf(pending)
  const stop = prices.stop
  const future = isContinuous(pending.symbol)
  const tick = tickOf(pending) ?? TICK
  const multiplier = priced?.future?.multiplier ?? 1
  return KINDS.flatMap((kind) => {
    const price = prices[kind]
    if (price === null || price === undefined) return []
    const percent = entry === null ? null : percentOf(price, entry)
    const size = priced?.quantity ?? 0
    const refusal = entry === null ? null : sideRefusal(pending, kind, price, entry)
    const estimate = buysOption(pending) && refusal === null ? optionResult(live, kind, price) : null
    const result =
      entry === null || size <= 0
        ? estimate
        : legResult(price, { long: pending.side === 'long', size, multiplier, average: entry, last: entry, tick, option: false })
    // A future's reads in points and dollars, any other's with its percent
    const points = future && entry !== null
    const label = points
      ? [`${PREFIXES[kind]} ${pointsLabel(price, entry, pending.side === 'long', tick, result)}`]
      : [`${PREFIXES[kind]} ${formatPrice(price)}`]
    if (!points && percent !== null) label.push(formatPercent(percent))
    if (!points && result !== null) label.push(`${pending.option ? '≈ ' : ''}${formatResult(result)}`)
    if (kind === 'take_profit' && entry !== null && stop != null && stop !== entry)
      label.push(`${Number((Math.abs(price - entry) / Math.abs(entry - stop)).toFixed(1))}R`)
    const removable = removableLeg(pending, kind)
    return [{ kind, price, percent, result, removable, refusal, label: label.join(' · ') }]
  })
}

// What an option bought now is estimated to lose at its stop or win at its target, by its delta alone
function optionResult(live: OpenPreview | null, kind: LegKind, price: number): number | null {
  if (!live?.option || live.quantity <= 0 || live.spot == null) return null
  if (kind === 'stop') return live.loss_per_contract == null ? null : -live.quantity * live.loss_per_contract
  return live.quantity * Math.abs(live.option.delta) * Math.abs(price - live.spot) * 100
}

// A leg the user added can be removed, but not the stop a future or an option can't go without
function removableLeg(pending: PendingOpen, kind: LegKind): boolean {
  return pending.added[kind] === true && !(kind === 'stop' && (pending.option !== undefined || isContinuous(pending.symbol)))
}

/** The leg at a raw price, on the tick; wherever it is, even on the wrong side of the entry. */
export function dragLeg(pending: PendingOpen, kind: LegKind, raw: number): PendingOpen {
  const tick = tickOf(pending)
  if (pending.sending || pending.drawn || tick === null) return pending
  const shown = openLegs(pending).find((leg) => leg.kind === kind)
  const price = onItsTick(raw, tick)
  if (shown === undefined || price === shown.price) return pending
  return { ...pending, typed: { ...pending.typed, [kind]: price }, confirming: null }
}

/** The shares to open, null going back to the automatic quantity. */
export function setQuantity(pending: PendingOpen, quantity: number | null): PendingOpen {
  if (pending.sending || quantity === pending.quantity) return pending
  return { ...pending, quantity, confirming: null }
}

/** The legs the entry line's SL and TP buttons offer: none until the backend has said what the settings give. */
export function missingLegs(pending: PendingOpen): LegKind[] {
  if (pending.preview === null || pending.sending || pending.drawn) return []
  const shown = openLegs(pending)
  return KINDS.filter((kind) => !shown.some((leg) => leg.kind === kind))
}

/** Adds a leg there is none of, at the distance kept from the entry. */
export function addLeg(pending: PendingOpen, kind: LegKind): PendingOpen {
  // An option's preview gives the premium as its entry
  const entry = pending.price ?? (pending.option ? pending.preview?.spot : pending.preview?.entry)
  const tick = tickOf(pending)
  if (pending.sending || pending.drawn || entry == null || tick === null) return pending
  if (openLegs(pending).some((leg) => leg.kind === kind)) return pending
  const distance = pending.distances[pending.option ? 'underlying' : distancesKey(false, isContinuous(pending.symbol))][kind] / 100
  // The stop on the losing side of the entry, the take profit on the winning one
  const direction = (kind === 'stop' ? -1 : 1) * (pending.side === 'long' ? 1 : -1)
  return {
    ...pending,
    typed: { ...pending.typed, [kind]: onItsTick(entry * (1 + direction * distance), tick) },
    added: { ...pending.added, [kind]: true },
    confirming: null,
  }
}

/** The ✕ of an added leg's line. */
export function removeLeg(pending: PendingOpen, kind: LegKind): PendingOpen {
  if (pending.sending || !removableLeg(pending, kind)) return pending
  const typed = { ...pending.typed }
  const added = { ...pending.added }
  delete typed[kind]
  delete added[kind]
  return { ...pending, typed, added, confirming: null }
}

/** The bar by the entry line: what would be sent, what to warn of, and Transmit. */
export type OpenBar = {
  mode: 'paper' | 'live' | null
  quantity: string | null
  // It was typed, so blanking it goes back to the automatic one
  typed: boolean
  // Shares' cost; a future shows what it ties up and controls instead
  cost: string | null
  risk: string | null
  cap: string | null
  bidAsk: ReturnType<typeof describeBidAsk>
  session: string | null
  label: 'Transmit' | 'Confirm LIVE'
  disabled: boolean
  sending: boolean
  // Why Transmit is disabled, null while sending or when it isn't
  reason: string | null
  // A future's alone: its quantity is of contracts
  future?: FutureBar
  // A drawn entry's alone: the order that waits (null until the backend has said) and what to warn of
  waits?: { order: string | null; warning: string }
  // An option's alone (null until the backend has said)
  option?: OptionBar | null
}

/** What an option's bar says besides: a drawn entry's values are estimates there (spec 75). */
export type OptionBar = {
  // `Oct 22 · 400 C · Δ 0.30`
  contract: string
  // Its premium: how it is bought now, or what it is estimated to be at a drawn entry
  premium: string
  loss: string | null
  // Whether the target is sent, and how
  target: string
  // What the IV filter warns of
  warnings: string[]
}

/** What a future's bar says besides (spec 72): each null until the backend has said. */
export type FutureBar = {
  // `Mar27`
  month: string | null
  margin: string | null
  notional: string | null
  // What it loses at its stop with its commissions, and how far past the Risk
  loss: string | null
  overRisk: string | null
}

function futureBar(live: OpenPreview | null): FutureBar {
  const known = live?.future ? live : null
  return {
    month: describeMonth(known),
    margin: known && describeMargin(known),
    notional: known && formatDollars(known.notional!),
    loss: known && describeLossAtStop(known),
    overRisk: known && describeOverRisk(known),
  }
}

function optionBar(pending: PendingOpen, live: OpenPreview | null): OptionBar | null {
  const option = live?.option
  if (!live || !option) return null
  const { underlying_stop: stop, underlying_target: target, symbol } = live
  const loss = describeLossAtStop(live)
  return {
    contract: describeContract(option),
    premium: buysOption(pending)
      ? `Premium ${formatDollars(live.entry)} · ${live.order_type === 'MKT' ? 'market' : 'limit'} order`
      : `≈ ${formatDollars(live.entry)} premium · ≈ Δ ${option.delta.toFixed(2)} at ${formatPrice(live.entry_price ?? entryOf(pending)!)}`,
    loss,
    target:
      target == null || stop == null
        ? 'No target is sent'
        : `Stop and target go as one order: a market sell at ${symbol} ${formatPrice(stop)} or ${formatPrice(target)}`,
    warnings: describeIv(symbol, live).warnings,
  }
}

// An option trades, and its stop and target count, in regular hours alone
const OPTION_WAITS =
  'Out of regular hours: the order waits for the open, where a gap past the stop would sell what is bought at once'

function waitingFor(live: OpenPreview | null): NonNullable<OpenBar['waits']> {
  if (live?.option) {
    const at = live.entry_side === 'above' ? '≥' : '≤'
    return { order: `Market buy once ${live.symbol} ${at} ${formatPrice(live.entry_price!)}`, warning: CLOSED_WARNING }
  }
  const name = live && WAITING_NAMES[live.order_type]
  return { order: name ? `${name} at ${formatPrice(live.entry)}` : null, warning: CLOSED_WARNING }
}

function blockedBy(pending: PendingOpen, account: AccountMessage | null, mode: 'paper' | 'live' | null): string | null {
  if (pending.sent !== null) return pending.sent
  if (!connected(account)) return 'IB is not connected'
  if (mode === null) return 'Account mode (PAPER / LIVE) unknown: wait for the account'
  const wrong = openLegs(pending).find((leg) => leg.refusal !== null)
  if (wrong) return wrong.refusal
  const answered = pending.answered === JSON.stringify(requestFor(pending))
  if (pending.needsStop && pending.option) return `Waiting for the price of ${pending.symbol}`
  // With no price the born stop never comes: IB's reason for that is the backend's refusal
  if (pending.needsStop && !(answered && pending.price === null && pending.refusal !== null)) return CHECKING
  if (!answered) return CHECKING
  if (pending.refusal !== null) return pending.refusal
  // Nothing goes to a future's month the chart hasn't said it draws
  if (isContinuous(pending.symbol) && pending.month === null) return 'Waiting for the chart’s contract month'
  const live = livePreview(pending)
  return live === null ? CHECKING : liveProblem(live)
}

export function openBar(
  pending: PendingOpen,
  {
    account,
    mode,
    quote,
    session = 'open',
  }: { account: AccountMessage | null; mode: 'paper' | 'live' | null; quote: EntryQuote | null; session?: Session },
): OpenBar {
  const live = livePreview(pending)
  const reason = pending.sending ? null : blockedBy(pending, account, mode)
  const future = isContinuous(pending.symbol)
  return {
    mode,
    quantity: live && live.quantity.toLocaleString('en-US'),
    typed: pending.quantity !== null,
    cost: live && !future ? `${pending.option && pending.drawn ? '≈ ' : ''}${formatDollars(live.cost)}` : null,
    risk: live && describeRisk(live),
    cap: live && describeCap(live),
    // A drawn entry's option isn't quoted
    bidAsk: describeBidAsk(pending.option && pending.drawn ? null : quote),
    session: buysOption(pending) ? (session === 'open' ? null : OPTION_WAITS) : live && describeSession(live),
    label: pending.confirming === null ? 'Transmit' : 'Confirm LIVE',
    disabled: pending.sending || reason !== null,
    sending: pending.sending,
    reason,
    ...(future ? { future: futureBar(live) } : {}),
    ...(pending.drawn ? { waits: waitingFor(live) } : {}),
    ...(pending.option ? { option: optionBar(pending, live) } : {}),
  }
}

/**
 * A click on Transmit (never Enter): the pending Open after it and the request
 * to send now (`placeOpen`), if any. PAPER sends on it, LIVE on a second one as
 * a pending Bracket. Once there is a `send`, success discards the pending Open
 * and a refusal goes to `sendFailed`.
 */
export function transmit(
  pending: PendingOpen,
  account: AccountMessage | null,
  mode: 'paper' | 'live' | null,
  { at, detail, confirmed }: Click,
): { pending: PendingOpen; send: OpenRequest | null } {
  if (detail > 1 || openBar(pending, { account, mode, quote: null }).disabled) return { pending, send: null }
  if (mode === 'live' && !confirmed) {
    const click = liveClick(pending.confirming, at)
    if (click === 'arm') return { pending: { ...pending, confirming: at }, send: null }
    if (click === 'wait') return { pending, send: null }
  }
  const side = pending.drawn && { entry_side: pending.preview!.entry_side }
  // The contract on screen, which the ranking could change by now
  const contract = buysOption(pending) && { con_id: pending.preview!.option!.con_id }
  return {
    pending: { ...pending, confirming: null, sending: true },
    send: { ...requestFor(pending), ...side, ...contract },
  }
}

/** The distances from the underlying of the legs of an option sent now, for the next one to start with; null for any other. */
export function sentDistances(pending: PendingOpen): Partial<Distances> | null {
  const { price, typed } = pending
  if (!buysOption(pending) || price === null) return null
  const percent = (leg: number) => Math.round((Math.abs(leg - price) / price) * 10_000) / 100
  // Under half a hundredth it would start at the price
  return Object.fromEntries(
    Object.entries(typed)
      .map(([kind, leg]) => [kind, percent(leg)] as const)
      .filter(([, distance]) => distance > 0),
  )
}

/** The chain to quote for an option bought now (`watch_chain_quotes`): its underlying, and its contract once the backend has said it. */
export function optionWatch(pending: PendingOpen | null): { symbol: string; con_ids: number[] } | null {
  if (pending === null || !buysOption(pending)) return null
  const conId = pending.preview?.option?.con_id
  return { symbol: pending.symbol, con_ids: conId === undefined ? [] : [conId] }
}

/** The pending Open of an option with its contract's live quote, and that quote for its bar. */
export function withChainQuotes(
  pending: PendingOpen,
  chain: ChainQuotesMessage | null,
): { pending: PendingOpen; spot: number | null; quote: EntryQuote | null } {
  if (!buysOption(pending) || chain === null || chain.symbol !== pending.symbol.trim().toUpperCase())
    return { pending, spot: null, quote: null }
  const heard = chain.quotes.find((row) => row.con_id === pending.preview?.option?.con_id)
  if (!heard) return { pending, spot: chain.spot, quote: null }
  const { con_id, bid, ask, delta } = heard
  const mid = bid !== null && ask !== null && ask >= bid ? (bid + ask) / 2 : null
  const quote = { symbol: chain.symbol, con_id, bid, ask, last: null, mid, subscribed: true, stale: chain.stale }
  const before = pending.premium
  if (pending.sending || (before?.con_id === con_id && before.mid === mid && before.delta === delta))
    return { pending, spot: chain.spot, quote }
  return { pending: { ...pending, premium: { con_id, mid, delta } }, spot: chain.spot, quote }
}

/** The backend or IB refused it: still there to try again, once previewed anew, but for one `sent` all the same, which is only to discard. */
export function sendFailed(pending: PendingOpen, sent: string | null = null): PendingOpen {
  return outdated({ ...pending, sending: false, sent })
}

/** The notice for a Transmit that was refused. */
export function openFailureNotice(pending: PendingOpen, reason: string): string {
  return `Couldn't ${openTitle(kindOf(pending), pending.symbol)}: ${reason}`
}

/** Escape or the ✕: null, discarded with nothing sent; while sending they do nothing. */
export function discardOpen(pending: PendingOpen): PendingOpen | null {
  return pending.sending ? pending : null
}

/** What the chart it is on must show (`drawnOn`): the ticker's shares. */
export function instrumentOf(pending: PendingOpen): Instrument {
  return { id: 0, symbol: pending.symbol, option: false }
}

/** The pending Open and the chart (its index in the layout) it is on, as a `PlacedBracket`. */
export type PlacedOpen = {
  pending: PendingOpen
  chart: number
  arrived: boolean
  from?: ChartShown
}

/**
 * The pending Open after the live entry, the account's news and what its chart
 * shows now (null: no longer in the layout): null once discarded, the same
 * object when nothing changed. While sending nothing changes it.
 */
export function settlePlacedOpen<T extends PlacedOpen>(
  placed: T,
  price: number | null,
  account: AccountMessage | null,
  shown: ChartShown | null,
  basis: string,
): T | null {
  if (placed.pending.sending) return placed
  const arrived = shown === null ? null : arrivedOn(instrumentOf(placed.pending), placed, shown)
  if (arrived === null) return null
  const seen = arrived ? (shown!.future ?? null) : null
  // A future that rolled: its chart follows another month now
  if (seen && placed.pending.month !== null && seen.month !== placed.pending.month) return null
  const known =
    seen === null || (seen.month === placed.pending.month && seen.tick === placed.pending.tick)
      ? placed.pending
      : { ...placed.pending, month: seen.month, tick: seen.tick }
  const pending = syncOpen(known, price, account, basis)
  return pending === placed.pending && arrived === placed.arrived ? placed : { ...placed, pending, arrived }
}

/** LIVE's first click expired: Transmit asks for it again. */
export function disarmOpen(pending: PendingOpen): PendingOpen {
  return pending.confirming === null ? pending : { ...pending, confirming: null }
}

/**
 * Whether an Open of shares goes on the chart (the setting `order_ticket`; a
 * future's is `fut_order_ticket`, an option's `optionTicketOf`), and whether it starts with a stop added: the
 * settings give none and the backend would refuse it, as it does a Risk-sized
 * Open of shares and every future's.
 */
export function openTicketOf(effective: Values, future = false): { onChart: boolean; needsStop: boolean } {
  return {
    onChart: (future ? effective.fut_order_ticket : effective.order_ticket) === 'chart',
    needsStop: future
      ? !effective.fut_sl_percent
      : typeof effective.order_risk_percent === 'number' && !effective.order_sl_percent,
  }
}

/**
 * The same of a Buy Call / Buy Put (`opt_order_ticket`, spec 79), always with a
 * stop. The dialog has the chain the manual selection picks from.
 */
export function optionTicketOf(effective: Values): { onChart: boolean; needsStop: boolean } {
  return { onChart: effective.opt_order_ticket === 'chart' && effective.opt_selection !== 'manual', needsStop: true }
}

/**
 * The quote to keep as an Open is started on `symbol`, `watched` being what
 * the pending Open before it quoted. The same watch isn't asked again and the
 * backend sends only changes, so its quote stays; any other is old news.
 */
export function quoteAfterStart<T>(quote: T | null, watched: string | null, symbol: string): T | null {
  return watched === symbol ? quote : null
}

/** What its chart draws: the entry, the legs and the zones between them; null with no entry yet. */
export function openDrawn(pending: PendingOpen) {
  const average = (pending.option ? null : livePreview(pending)?.entry) ?? entryOf(pending)
  return average === null ? null : { average, legs: openLegs(pending), sending: pending.sending, zones: true }
}

/** The pending Open with a leg at a raw price, added if there is none: a leg line or an SL / TP button held or dropped there. */
export function legAt(pending: PendingOpen, kind: LegKind, raw: number): PendingOpen {
  return dragLeg(addLeg(pending, kind), kind, raw)
}
