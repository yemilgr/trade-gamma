// The pending Open (spec 67): an Open of shares adjusted on its chart and sent
// with Transmit. Nothing of it exists at IB, there is one thing pending at a
// time, and it sizes and refuses as the Open dialog does (openOrder.ts). Pure:
// the lines, the bar and the mouse are the chart's.

import { formatPrice } from './account.ts'
import { formatPercent, formatResult, legResult, percentOf, snap, type LegKind, type Remembered } from './bracket.ts'
import {
  describeBidAsk,
  describeCap,
  describeRisk,
  describeSession,
  formatDollars,
  liveProblem,
  openTitle,
  repriced,
  type EntryQuote,
  type OpenPreview,
  type OpenRequest,
  type Side,
} from './openOrder.ts'
import { arrivedOn, KINDS, liveClick, NAMES, PREFIXES, type ChartShown, type Click, type Instrument } from './pendingBracket.ts'
import type { Values } from './settings.ts'
import type { AccountMessage } from './types.ts'

const TICK = 0.01
const CHECKING = 'Checking…'
/** How long after an answer the preview is asked for again: the account, the Risk and the session move on. */
export const PREVIEW_EVERY_MS = 10_000

export type PendingOpen = {
  symbol: string
  side: Side
  // The live entry (ask for a long, bid for a short), null until quoted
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
  // The distances kept of a Bracket (`loadRemembered()`)
  distances: Remembered
  // LIVE: when Transmit was clicked once and now waits for the second, else null
  confirming: number | null
  // Transmit is in flight: nothing changes it
  sending: boolean
  // Why a Transmit was refused though its entry filled, or may still: it isn't sent again
  sent: string | null
}

export type NewOpen = {
  symbol: string
  side: Side
  // The Risk sizes it and the settings give no stop: it starts with one added
  needsStop: boolean
  distances: Remembered
}

export function newPendingOpen({ symbol, side, needsStop, distances }: NewOpen): PendingOpen {
  return {
    symbol,
    side,
    price: null,
    quantity: null,
    typed: {},
    preview: null,
    answered: null,
    refusal: null,
    basis: '',
    added: {},
    needsStop,
    distances,
    confirming: null,
    sending: false,
    sent: null,
  }
}

function requestFor(pending: PendingOpen): OpenRequest {
  const { symbol, side, quantity, typed } = pending
  return {
    symbol,
    side,
    quantity,
    ...(typed.stop === undefined ? {} : { stop_price: typed.stop }),
    ...(typed.take_profit === undefined ? {} : { take_profit_price: typed.take_profit }),
  }
}

/**
 * The preview to ask for (`previewOpen`), its answer going to `withPreview` or
 * `previewFailed` with the request; null while there is nothing worth asking.
 */
export function previewWanted(pending: PendingOpen): OpenRequest | null {
  if (pending.needsStop || openLegs(pending).some((leg) => leg.refusal !== null)) return null
  return requestFor(pending)
}

// Whether what was asked, under that basis, is still what would be sent
function isCurrent(pending: PendingOpen, asked: OpenRequest, basis: string): boolean {
  return basis === pending.basis && JSON.stringify(asked) === JSON.stringify(requestFor(pending))
}

// The quantity and the legs a Transmit would send, as shown
function sends(pending: PendingOpen): string {
  const live = livePreview(pending)
  return JSON.stringify(live && [live.quantity, live.stop_loss, live.take_profit])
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
  const { preview, quantity, typed } = pending
  if (preview === null) return null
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
    pending.price ?? preview.entry,
  )
  return target === undefined ? worked : { ...worked, take_profit: target }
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
  if (next.needsStop && next.price !== null) next = addLeg({ ...next, needsStop: false }, 'stop')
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
function sideRefusal(side: Side, kind: LegKind, price: number, entry: number): string | null {
  const below = (side === 'long') === (kind === 'stop')
  if (below ? price < entry : price > entry) return null
  const name = NAMES[kind].replace(/^./, (first) => first.toUpperCase())
  return `${name} ${formatDollars(price)} must be ${below ? 'below' : 'above'} the entry ${formatDollars(entry)} for a ${side}`
}

/** The lines of the legs, the stop first. */
export function openLegs(pending: PendingOpen): OpenLeg[] {
  const live = livePreview(pending)
  const entry = live?.entry ?? pending.price
  const prices: Partial<Record<LegKind, number | null>> = live
    ? { stop: live.stop_loss, take_profit: live.take_profit }
    : pending.typed
  const stop = prices.stop
  return KINDS.flatMap((kind) => {
    const price = prices[kind]
    if (price === null || price === undefined) return []
    const percent = entry === null ? null : percentOf(price, entry)
    const size = live?.quantity ?? 0
    const result =
      entry === null || size <= 0
        ? null
        : legResult(price, { long: pending.side === 'long', size, multiplier: 1, average: entry, last: entry, tick: TICK, option: false })
    const label = [`${PREFIXES[kind]} ${formatPrice(price)}`]
    if (percent !== null) label.push(formatPercent(percent))
    if (result !== null) label.push(formatResult(result))
    if (kind === 'take_profit' && entry !== null && stop != null && stop !== entry)
      label.push(`${Number((Math.abs(price - entry) / Math.abs(entry - stop)).toFixed(1))}R`)
    const refusal = entry === null ? null : sideRefusal(pending.side, kind, price, entry)
    return [{ kind, price, percent, result, removable: pending.added[kind] === true, refusal, label: label.join(' · ') }]
  })
}

/** The leg at a raw price, on the tick; wherever it is, even on the wrong side of the entry. */
export function dragLeg(pending: PendingOpen, kind: LegKind, raw: number): PendingOpen {
  if (pending.sending) return pending
  const shown = openLegs(pending).find((leg) => leg.kind === kind)
  const price = Math.max(snap(raw, TICK), TICK)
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
  if (pending.preview === null || pending.sending) return []
  const shown = openLegs(pending)
  return KINDS.filter((kind) => !shown.some((leg) => leg.kind === kind))
}

/** Adds a leg there is none of, at the distance kept from the entry. */
export function addLeg(pending: PendingOpen, kind: LegKind): PendingOpen {
  const entry = pending.price ?? pending.preview?.entry
  if (pending.sending || entry === undefined || openLegs(pending).some((leg) => leg.kind === kind)) return pending
  const distance = pending.distances.share[kind] / 100
  // The stop on the losing side of the entry, the take profit on the winning one
  const direction = (kind === 'stop' ? -1 : 1) * (pending.side === 'long' ? 1 : -1)
  return {
    ...pending,
    typed: { ...pending.typed, [kind]: Math.max(snap(entry * (1 + direction * distance), TICK), TICK) },
    added: { ...pending.added, [kind]: true },
    confirming: null,
  }
}

/** The ✕ of an added leg's line. */
export function removeLeg(pending: PendingOpen, kind: LegKind): PendingOpen {
  if (pending.sending || !pending.added[kind]) return pending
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
}

function blockedBy(pending: PendingOpen, account: AccountMessage | null, mode: 'paper' | 'live' | null): string | null {
  if (pending.sent !== null) return pending.sent
  if (!connected(account)) return 'IB is not connected'
  if (mode === null) return 'Account mode (PAPER / LIVE) unknown: wait for the account'
  const wrong = openLegs(pending).find((leg) => leg.refusal !== null)
  if (wrong) return wrong.refusal
  if (pending.needsStop || pending.answered !== JSON.stringify(requestFor(pending))) return CHECKING
  if (pending.refusal !== null) return pending.refusal
  const live = livePreview(pending)
  return live === null ? CHECKING : liveProblem(live)
}

export function openBar(
  pending: PendingOpen,
  { account, mode, quote }: { account: AccountMessage | null; mode: 'paper' | 'live' | null; quote: EntryQuote | null },
): OpenBar {
  const live = livePreview(pending)
  const reason = pending.sending ? null : blockedBy(pending, account, mode)
  return {
    mode,
    quantity: live && live.quantity.toLocaleString('en-US'),
    typed: pending.quantity !== null,
    cost: live && formatDollars(live.cost),
    risk: live && describeRisk(live),
    cap: live && describeCap(live),
    bidAsk: describeBidAsk(quote),
    session: live && describeSession(live),
    label: pending.confirming === null ? 'Transmit' : 'Confirm LIVE',
    disabled: pending.sending || reason !== null,
    sending: pending.sending,
    reason,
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
  { at, detail }: Click,
): { pending: PendingOpen; send: OpenRequest | null } {
  if (detail > 1 || openBar(pending, { account, mode, quote: null }).disabled) return { pending, send: null }
  if (mode === 'live') {
    const click = liveClick(pending.confirming, at)
    if (click === 'arm') return { pending: { ...pending, confirming: at }, send: null }
    if (click === 'wait') return { pending, send: null }
  }
  return { pending: { ...pending, confirming: null, sending: true }, send: requestFor(pending) }
}

/** The backend or IB refused it: still there to try again, once previewed anew, but for one `sent` all the same, which is only to discard. */
export function sendFailed(pending: PendingOpen, sent: string | null = null): PendingOpen {
  return outdated({ ...pending, sending: false, sent })
}

/** The notice for a Transmit that was refused. */
export function openFailureNotice(pending: PendingOpen, reason: string): string {
  return `Couldn't ${openTitle(pending.side, pending.symbol)}: ${reason}`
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
  const pending = syncOpen(placed.pending, price, account, basis)
  return pending === placed.pending && arrived === placed.arrived ? placed : { ...placed, pending, arrived }
}

/** LIVE's first click expired: Transmit asks for it again. */
export function disarmOpen(pending: PendingOpen): PendingOpen {
  return pending.confirming === null ? pending : { ...pending, confirming: null }
}

/**
 * Whether an Open of shares goes on the chart (the setting `order_ticket`), and
 * whether it starts with a stop added: the Risk sizes it and the settings give
 * none, which the backend would refuse.
 */
export function openTicketOf(effective: Values): { onChart: boolean; needsStop: boolean } {
  return {
    onChart: effective.order_ticket === 'chart',
    needsStop: typeof effective.order_risk_percent === 'number' && !effective.order_sl_percent,
  }
}

/**
 * The quote to keep as an Open is started on `symbol`, `watched` being what
 * the pending Open before it quoted. The same watch isn't asked again and the
 * backend sends only changes, so its quote stays; any other is old news.
 */
export function quoteAfterStart(quote: EntryQuote | null, watched: string | null, symbol: string): EntryQuote | null {
  return watched === symbol ? quote : null
}

/** What its chart draws: the entry, the legs and the zones between them; null with no entry yet. */
export function openDrawn(pending: PendingOpen) {
  const average = livePreview(pending)?.entry ?? pending.price
  return average === null ? null : { average, legs: openLegs(pending), sending: pending.sending, zones: true }
}

/** The pending Open with a leg at a raw price, added if there is none: a leg line or an SL / TP button held or dropped there. */
export function legAt(pending: PendingOpen, kind: LegKind, raw: number): PendingOpen {
  return dragLeg(addLeg(pending, kind), kind, raw)
}
