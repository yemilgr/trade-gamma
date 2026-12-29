// The Open dialog's model (spec 25): pure, so vitest reads it.

import { monthName } from './futures.ts'
import type { Session } from './marketStatus.ts'

export type Side = 'long' | 'short'

/** What an Open buys: shares long or short, or a call or a put (always a long position). */
export type OpenKind = Side | 'call' | 'put'

/** The contract the backend chose, or was told to. */
export type OpenOption = {
  expiration: string
  strike: number
  right: 'C' | 'P'
  delta: number
  con_id: number
  // Of one that waits for a drawn entry (spec 75), where `delta` and the entry are the estimates there
  premium_now?: number
  delta_now?: number
}

/** The month an Open of an index future goes to, and what a point of its price is worth. */
export type OpenFuture = { root: string; contract_month: string; multiplier: number }

/**
 * What the IV filter says of an option's underlying (spec 36): all absent
 * with no cap set, a measure null without data, `iv_reject` the reason
 * without the ticker.
 */
export type IvReport = {
  iv_rank?: number | null
  iv_hv_ratio?: number | null
  iv_reject?: string | null
  iv_notices?: string[]
}

/** What the backend says an Open would send (`POST /api/orders/preview`). */
export type OpenPreview = IvReport & {
  symbol: string
  side: Side
  mode: 'paper' | 'live'
  order_type: 'MKT' | 'LMT' | 'STP' | 'STP LMT'
  // A drawn entry's alone (spec 75): that price, which side of the price now it is on, and its drawing
  entry_price?: number
  entry_side?: 'above' | 'below'
  drawing_id?: string
  entry: number
  quantity: number
  cost: number
  stop_loss: number | null
  take_profit: number | null
  // What the legs come from, to work them out again from a live entry
  stop_loss_percent: number | null
  take_profit_percent: number | null
  tick: number
  // Only for an option
  option?: OpenOption
  // Only for an index future (spec 72): its month, and the notional the position controls
  future?: OpenFuture
  notional?: number
  // The margin the whole quantity ties up and one contract's, and about what opening and closing costs;
  // each null when IB didn't say (spec 72)
  margin?: number | null
  margin_per_contract?: number | null
  commission?: number | null
  commission_per_contract?: number | null
} & Partial<SizingPreview> & Partial<OptionPreview> & Partial<SharesPreview>

/**
 * What the preview of an option says of its stop (spec 69), absent for shares:
 * the price of the underlying its Underlying stop is at and what the underlying
 * is at, null without one, and what a contract loses at its stop in dollars, an
 * estimate for an Underlying one, or its whole premium with none.
 */
export type OptionPreview = {
  underlying_stop: number | null
  // A waiting one's (spec 75): the price of the underlying it takes its profit at, in the stop's order
  underlying_target?: number | null
  spot: number | null
  loss_per_contract: number | null
}

/** What limits a Risk Quantity: the Budget, or the buying power, a future's the available funds. */
export type Cap = 'budget' | 'buying_power' | 'available_funds'

/** How the preview was sized and what it loses (specs 51 and 69). */
export type SizingPreview = {
  // What the whole Open loses at its stop, null with none
  loss_at_stop: number | null
  // null with no Risk set; its dollars, without net liquidation
  risk: { dollars: number | null; percent: number } | null
  sized_by: 'risk' | 'budget' | 'typed'
  // The one that cut the Risk Quantity, and the dollars of both (only when the Risk sizes it)
  cap: { by: Cap; dollars: number } | null
  caps: Caps | null
}

/** The dollars of each cap that applies to the instrument, null for one that doesn't. */
export type Caps = Partial<Record<Cap, number | null>>

/** What the preview of an Open of shares says besides (spec 51), absent for an option. */
export type SharesPreview = {
  // The stop typed, which doesn't move with the entry; null for the settings' percent's, or none
  stop_price: number | null
  // The take profit typed (spec 67), which doesn't move with the entry either; null for the settings'
  take_profit_price: number | null
  // The stop distances the take profit is at, null when it's the settings' percent's
  take_profit_multiple: number | null
  // The market's session and, in the pre-market and the post-market, how far past its trigger the
  // stop's limit is, in % (spec 66); null in any other
  session: Session
  outside_rth_offset: number | null
}

/** A drawn position's three prices (spec 75), and its id. */
export type DrawnPrices = { id: string; entry: number; stop: number; target: number }

/** What an Open of options from those prices asks, besides its quantity and contract. */
export function drawnRequest({ id, entry, stop, target }: DrawnPrices) {
  return { entry_price: entry, drawing_id: id, underlying_stop: stop, underlying_target: target }
}

/** What a waiting entry is warned of, on the chart and in the dialog. */
export const CLOSED_WARNING = 'With the app closed nothing cancels this entry, even if the plan is spoiled'

/** An Open as asked: no quantity is the Risk's or the Budget's, no `stop_price` the settings' stop, no `take_profit_price` the settings' target; `con_id` names the option's contract. */
export type OpenRequest = {
  symbol: string
  side: Side
  quantity: number | null
  stop_price?: number
  take_profit_price?: number
  option?: 'call' | 'put'
  con_id?: number
  underlying_stop?: number
  underlying_target?: number
  // A future's: the month the chart draws, or the dialog's preview shows, which the backend refuses to change (spec 72)
  contract_month?: string
  // One that waits for a drawn entry (spec 75): the price, its drawing, and the side its preview gave
  entry_price?: number
  drawing_id?: string
  entry_side?: 'above' | 'below'
}

/**
 * What a Confirm sends of the request previewed: a future's names the month the
 * preview shows, so a roll since then refuses it (spec 72).
 */
export function confirmedOf(request: OpenRequest, preview: OpenPreview): OpenRequest {
  return preview.future ? { ...request, contract_month: preview.future.contract_month } : request
}

/** The request for what kind of Open, a quantity (null: an automatic one), for an option its contract, and the stop typed: a price of the shares, or of an option's underlying. */
export function requestOf(
  kind: OpenKind,
  symbol: string,
  quantity: number | null,
  conId?: number,
  stopPrice: number | null = null,
): OpenRequest {
  if (kind === 'call' || kind === 'put') {
    return {
      symbol,
      side: 'long',
      quantity,
      option: kind,
      ...(conId === undefined ? {} : { con_id: conId }),
      ...(stopPrice === null ? {} : { underlying_stop: stopPrice }),
    }
  }
  return { symbol, side: kind, quantity, ...(stopPrice === null ? {} : { stop_price: stopPrice }) }
}

/** The side of the position an Open takes, which colors Confirm: a call is long, a put short. */
export function sideOf(kind: OpenKind): Side {
  return kind === 'long' || kind === 'call' ? 'long' : 'short'
}

/** Whether a key that opens the dialog may: not typing, not over a selection, no dialog open. */
export function opensFromKey(context: {
  inTextField: boolean
  hasSelection: boolean
  dialogOpen: boolean
}): boolean {
  return !context.inTextField && !context.hasSelection && !context.dialogOpen
}

export type ParsedQuantity =
  | { type: 'blank' }
  | { type: 'quantity'; value: number }
  | { type: 'invalid' }

/** The quantity field's text: blank (the Budget sizes it), a whole positive number, or invalid. */
export function parseQuantity(text: string): ParsedQuantity {
  const trimmed = text.trim()
  if (trimmed === '') return { type: 'blank' }
  if (!/^\d+$/.test(trimmed)) return { type: 'invalid' }
  const value = Number(trimmed)
  return value > 0 ? { type: 'quantity', value } : { type: 'invalid' }
}

export type ParsedStop = { type: 'blank' } | { type: 'price'; value: number } | { type: 'invalid' }

/** The text of the Stop price field, or an option's Underlying stop: blank (the settings' stop, or none), a price over 0, or invalid. */
export function parseStop(text: string): ParsedStop {
  const trimmed = text.trim()
  if (trimmed === '') return { type: 'blank' }
  if (!/^(\d+\.?\d*|\.\d+)$/.test(trimmed)) return { type: 'invalid' }
  const value = Number(trimmed)
  return value > 0 && Number.isFinite(value) ? { type: 'price', value } : { type: 'invalid' }
}

/** What the empty quantity field says: what will size the Open. */
export function quantityPlaceholder(riskSet: boolean): string {
  return riskSet ? 'auto (risk)' : 'from Budget'
}

/** The dialog's title split for coloring: the verb, the uppercase term and the side's tone. */
export function openAction(kind: OpenKind): { verb: 'Buy' | 'Open'; term: 'LONG' | 'SHORT' | 'CALL' | 'PUT'; tone: Side } {
  const verb = kind === 'call' || kind === 'put' ? 'Buy' : 'Open'
  return { verb, term: kind.toUpperCase() as 'LONG' | 'SHORT' | 'CALL' | 'PUT', tone: sideOf(kind) }
}

/** The dialog's title. */
export function openTitle(kind: OpenKind, symbol: string): string {
  const { verb, term } = openAction(kind)
  return `${verb} ${term} ${symbol}`
}

/** `Mar27`, the month a future's Open goes to; null for anything else. */
export function describeMonth(preview: OpenPreview | null): string | null {
  return preview?.future ? monthName(preview.future.contract_month) : null
}

// A leg of a future, in points from the entry: a loss for the stop, a gain for the target
function pointsLeg(preview: OpenPreview, price: number | null, leg: 'stop' | 'target'): string {
  if (price === null) return '--'
  return `${formatDollars(price)} · ${leg === 'stop' ? '−' : '+'}${formatPoints(stopDistance(preview.entry, price))}`
}

function formatPoints(points: number): string {
  return `${points.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 })} pts`
}

/** A leg with the percent of the entry the settings give it: `$0.34 · −20%` (stop loss), `$0.60 · +40%`; `--` with no price. */
export function describeLeg(price: number | null, percent: number | null, leg: 'stop' | 'target'): string {
  if (price === null) return '--'
  if (!percent) return formatDollars(price)
  return `${formatDollars(price)} · ${leg === 'stop' ? '−' : '+'}${Number(percent.toFixed(2))}%`
}

/**
 * The stop loss: an option's Underlying stop as `TSLA ≤ $396.00 · $2.00 away`
 * (`≥` for a put), how far the underlying is from it; else as any leg.
 */
export function describeStopLoss(preview: OpenPreview | null): string {
  const { underlying_stop: stop, spot, option } = preview ?? {}
  if (preview?.future) return pointsLeg(preview, preview.stop_loss, 'stop')
  if (preview === null || stop == null || spot == null)
    return describeLeg(preview?.stop_loss ?? null, preview?.stop_loss_percent ?? null, 'stop')
  const side = option?.right === 'P' ? '≥' : '≤'
  // A waiting one's underlying is at its entry when the stop starts to count
  const from = preview.entry_price ?? spot
  return `${preview.symbol} ${side} ${formatDollars(stop)} · ${formatDollars(stopDistance(from, stop))} away`
}

/** What the Open loses at its stop; an estimate (`≈ $400.00`) for an Underlying stop. Null with no stop to say it of. */
export function describeLossAtStop(preview: OpenPreview): string | null {
  if (preview.loss_at_stop == null) return null
  // A future's commissions are a large part of what a nano puts at stake; they count in nothing
  const commissions = preview.commission == null ? '' : ` + about ${formatDollars(preview.commission)} in commissions`
  return `${preview.underlying_stop == null ? '' : '≈ '}${formatDollars(preview.loss_at_stop)}${commissions}`
}

/** `$8,000.00: 16× your Risk` for a future's quantity that loses more than the Risk at its stop, else null. */
export function describeOverRisk(preview: OpenPreview): string | null {
  const { future, loss_at_stop: loss, risk } = preview
  if (!future || loss == null || risk?.dollars == null || loss <= risk.dollars) return null
  return `${formatDollars(loss)}: ${Number((loss / risk.dollars).toFixed(1))}× your Risk`
}

/** What a future's Open ties up, `N/A` when IB didn't say; null for anything else. */
export function describeMargin(preview: OpenPreview): string | null {
  if (!preview.future) return null
  return preview.margin == null ? 'N/A' : formatDollars(preview.margin)
}

/** The most an option can lose, its whole premium, whatever its stop. Null for shares. */
export function describeMaxLoss(preview: OpenPreview): string | null {
  return preview.option ? formatDollars(preview.cost) : null
}

/** The take profit: `$204.00 · 2× stop distance` when that's what places it, else as any leg; none goes beside an Underlying stop. */
export function describeTarget(preview: OpenPreview): string {
  const target = preview.underlying_target
  if (target != null) {
    const side = preview.option?.right === 'P' ? '≤' : '≥'
    return `${preview.symbol} ${side} ${formatDollars(target)} · in the stop’s order`
  }
  if (preview.underlying_stop != null) return 'not sent with an Underlying stop'
  if (preview.future) return pointsLeg(preview, preview.take_profit, 'target')
  const multiple = preview.take_profit_multiple
  if (!multiple || preview.take_profit === null)
    return describeLeg(preview.take_profit, preview.take_profit_percent, 'target')
  return `${formatDollars(preview.take_profit)} · ${Number(multiple.toFixed(2))}× stop distance`
}

/**
 * The Risk of an Open: `$1,000.00 (1%) · $2.00/share` (the distance to the
 * stop, if it has one) or `$400.00 (1%) · $80.00/contract` (what one loses),
 * `N/A (1%, no net liquidation)` or `Off`; null for a preview that doesn't
 * tell it.
 */
export function describeRisk(preview: OpenPreview): string | null {
  if (preview.risk === undefined) return null
  if (preview.future) return describeFutureRisk(preview)
  if (preview.risk === null) return 'Off'
  const percent = `${Number(preview.risk.percent.toFixed(2))}%`
  if (preview.risk.dollars === null) return `N/A (${percent}, no net liquidation)`
  const loss = preview.option
    ? (preview.loss_per_contract ?? null)
    : preview.stop_loss === null
      ? null
      : stopDistance(preview.entry, preview.stop_loss)
  const each = loss === null ? '' : ` · ${formatDollars(loss)}/${preview.option ? 'contract' : 'share'}`
  return `${formatDollars(preview.risk.dollars)} (${percent})${each}`
}

// `$500.00 (1%) · 40.00 pts = $80.00/contract`: a future's says what a contract loses, Risk or none
function describeFutureRisk(preview: OpenPreview): string {
  const { risk, loss_per_contract: loss, stop_loss: stop } = preview
  const percent = risk ? `${Number(risk.percent.toFixed(2))}%` : ''
  const said = !risk
    ? 'Off'
    : risk.dollars === null
      ? `N/A (${percent}, no net liquidation)`
      : `${formatDollars(risk.dollars)} (${percent})`
  if (stop === null || loss == null) return said
  return `${said} · ${formatPoints(stopDistance(preview.entry, stop))} = ${formatDollars(loss)}/contract`
}

/**
 * What to know of an Open of shares sent out of regular hours (spec 66): in the
 * pre-market and the post-market its stop is a stop limit, and with the market
 * closed the order waits. Null in regular hours and for an option.
 */
export function describeSession(preview: OpenPreview): string | null {
  if (preview.session === 'closed') return 'Market closed: the order waits for the next open'
  if (preview.session !== 'pre' && preview.session !== 'post') return null
  const name = preview.session === 'pre' ? 'Pre-market' : 'Post-market'
  if (preview.stop_loss === null) return `${name}: sent as a limit that works outside regular hours`
  const offset = Number((preview.outside_rth_offset ?? 0).toFixed(2))
  return `${name}: sent as limits. The stop's limit is ${offset}% past its trigger: a jump past it leaves it unfilled`
}

const CAP_NAMES: Record<Cap, string> = { budget: 'Budget', buying_power: 'buying power', available_funds: 'available funds' }

/** `capped by Budget` when that's why there are fewer shares or contracts than the Risk gives, else null. */
export function describeCap(preview: OpenPreview): string | null {
  return preview.cap ? `capped by ${CAP_NAMES[preview.cap.by]}` : null
}

const MONEY = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
})

export function formatDollars(value: number): string {
  return MONEY.format(value)
}

/** The preview's cost as a sum, its quantity apart: `2` and ` × $100.00 = $200.00`; an option's counts its 100 shares. */
export function describeCost(preview: OpenPreview): { quantity: string; sum: string } {
  const times = preview.option ? ' × 100' : preview.future ? ` × ${preview.future.multiplier}` : ''
  return {
    quantity: preview.quantity.toLocaleString('en-US'),
    sum: ` × ${formatDollars(preview.entry)}${times} = ${formatDollars(preview.cost)}`,
  }
}

/**
 * The IV filter's part of the preview: a row per measure there is, and what
 * to warn of, the rejection (a contract picked by hand still goes) and the
 * measures with a cap but no data.
 */
export function describeIv(
  symbol: string,
  report: IvReport | null | undefined,
): { measures: { label: string; value: string }[]; warnings: string[] } {
  const { iv_rank: rank, iv_hv_ratio: ratio, iv_reject: reject, iv_notices: notices = [] } = report ?? {}
  const measures = []
  if (rank != null) measures.push({ label: 'IV rank', value: `${Math.round(rank * 100)}%` })
  if (ratio != null) measures.push({ label: 'IV / HV', value: ratio.toFixed(2) })
  const rejected = reject ? [`${symbol.trim().toUpperCase()} ${reject}: options are expensive`] : []
  return { measures, warnings: [...rejected, ...notices] }
}

const EXPIRY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
const STRIKE = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 })

/** The contract chosen: `Oct 22 · 101 C · Δ 0.40`. */
export function describeContract(option: OpenOption): string {
  const expiration = EXPIRY.format(new Date(`${option.expiration}T00:00:00Z`))
  return `${expiration} · ${STRIKE.format(option.strike)} ${option.right} · Δ ${option.delta.toFixed(2)}`
}

/**
 * Whether Confirm is enabled: a preview of what's typed that the live entry
 * hasn't spoiled (`liveProblem`), no order in flight and the account's PAPER /
 * LIVE badge known, so no order goes without it.
 */
export function canConfirm(state: {
  preview: OpenPreview | null
  quantity: ParsedQuantity
  stop: ParsedStop
  sending: boolean
  // Why it was refused though its entry filled, or may still: sent again it would buy twice
  sent?: string | null
  mode: 'paper' | 'live' | null
}): boolean {
  return (
    state.preview !== null &&
    liveProblem(state.preview) === null &&
    state.quantity.type !== 'invalid' &&
    state.stop.type !== 'invalid' &&
    !state.sending &&
    !state.sent &&
    state.mode !== null
  )
}

/**
 * Whether an auto Open sends now: the same as Confirm being enabled, once
 * only (`fired`), and not after a refusal, which stays on screen.
 */
export function autoConfirms(state: {
  auto: boolean
  fired: boolean
  refusal: string | null
  preview: OpenPreview | null
  quantity: ParsedQuantity
  stop: ParsedStop
  sending: boolean
  sent?: string | null
  mode: 'paper' | 'live' | null
}): boolean {
  return state.auto && !state.fired && state.refusal === null && canConfirm(state)
}

/** One contract of the chain the manual selection lists. */
export type ChainContract = {
  con_id: number
  strike: number
  bid: number
  ask: number
  spread: number
  delta: number
  volume: number
  // 0 to 100 as the auto pick ranks it, null if it fails a filter
  score: number | null
  // Why it fails the quality filters, or null; the backend refuses to buy one that does
  reject: string | null
}

export type ChainExpiration = { expiration: string; contracts: ChainContract[] }

export type ManualChain = IvReport & {
  selection: 'manual'
  spot: number
  // The contract auto would buy, null if none qualifies
  auto_con_id: number | null
  expirations: ChainExpiration[]
}

/** What `POST /api/orders/chain` answers: in `auto` nothing to choose from. */
export type Chain = { selection: 'auto' } | ManualChain

/** The expiration (by index) and contract (by con_id) the table has picked. */
export type Pick = { expiration: number; conId: number }

/** The auto pick, else the strike nearest the spot of the first expiration. */
export function initialPick(chain: ManualChain): Pick {
  const found = chain.expirations.findIndex((e) =>
    e.contracts.some((c) => c.con_id === chain.auto_con_id),
  )
  if (found >= 0 && chain.auto_con_id !== null) return { expiration: found, conId: chain.auto_con_id }
  const nearest = [...listed(chain.expirations[0]?.contracts ?? [])].sort(
    (a, b) => Math.abs(a.strike - chain.spot) - Math.abs(b.strike - chain.spot),
  )[0]
  return { expiration: 0, conId: nearest?.con_id ?? 0 }
}

/** The rows as the table lists them: the highest strike on top, like the chart's price axis. */
export function strikesTopDown(contracts: ChainContract[]): ChainContract[] {
  return [...contracts].sort((a, b) => b.strike - a.strike)
}

export type ChainSort = 'strike' | 'score'

/** The contracts the table lists: the ones that pass the filters, or all of them if none does (so the reasons can still be read). */
export function listed(contracts: ChainContract[]): ChainContract[] {
  const passing = contracts.filter((c) => c.reject === null)
  return passing.length > 0 ? passing : contracts
}

/** The rows in the order the table lists them: by strike (highest on top) or by score (best first, unscored last, ties by strike). */
export function sortedRows(contracts: ChainContract[], sort: ChainSort): ChainContract[] {
  const shown = listed(contracts)
  if (sort === 'strike') return strikesTopDown(shown)
  return [...shown].sort(
    (a, b) => (b.score ?? -1) - (a.score ?? -1) || b.strike - a.strike,
  )
}

/** A volume for the table: as is under 1,000, then `1.5K`, `1K`, `1.2M`. */
export function formatVolume(volume: number): string {
  const rounded = Math.round(volume)
  if (rounded < 1000) return String(rounded)
  const short = (value: number, unit: string) => `${Number(value.toFixed(1))}${unit}`
  if (rounded < 999_950) return short(rounded / 1000, 'K')
  return short(rounded / 1_000_000, 'M')
}

/** What `/ws` streams of one contract of the chain: null for what IB hasn't sent. */
export type ChainQuote = {
  con_id: number
  bid: number | null
  ask: number | null
  spread: number | null
  delta: number | null
  volume: number | null
}

/** The contracts with what the live quotes say laid over them (what isn't streamed yet stays as the chain gave it). */
export function withLiveQuotes(contracts: ChainContract[], live: ChainQuote[] | null): ChainContract[] {
  if (live === null || live.length === 0) return contracts
  const byId = new Map(live.map((quote) => [quote.con_id, quote]))
  return contracts.map((contract) => {
    const quote = byId.get(contract.con_id)
    if (!quote) return contract
    return {
      ...contract,
      bid: quote.bid ?? contract.bid,
      ask: quote.ask ?? contract.ask,
      spread: quote.spread ?? contract.spread,
      delta: quote.delta ?? contract.delta,
      volume: quote.volume ?? contract.volume,
    }
  })
}

/** The delta the chain's table shows for a contract (the streamed one, else the chain's), null if it isn't in the chain. */
export function chainDelta(chain: ManualChain, live: ChainQuote[] | null, conId: number): number | null {
  for (const expiration of chain.expirations) {
    const found = expiration.contracts.find((c) => c.con_id === conId)
    if (found) return withLiveQuotes([found], live)[0].delta
  }
  return null
}

/** The contract ids of every expiration of the chain: what the live quotes are asked for. */
export function chainConIds(chain: ManualChain): number[] {
  return chain.expirations.flatMap((e) => e.contracts.map((c) => c.con_id))
}

/**
 * Where the spot falls among rows listed highest strike first: `before` is
 * the index of the row the spot's line is drawn above (rows.length: under
 * all of them) and `nearest` the index of the strike closest to it (-1 with
 * no rows).
 */
export function spotSlot(rows: ChainContract[], spot: number): { before: number; nearest: number } {
  const below = rows.findIndex((row) => row.strike < spot)
  let nearest = -1
  rows.forEach((row, index) => {
    if (nearest < 0 || Math.abs(row.strike - spot) < Math.abs(rows[nearest].strike - spot)) nearest = index
  })
  return { before: below < 0 ? rows.length : below, nearest }
}

export type ChainMove = { type: 'row' | 'expiration'; step: 1 | -1 }

/** The move a key makes: arrows go through the rows, Page Up / Down through the expirations. */
export function chainKey(key: string): ChainMove | null {
  switch (key) {
    case 'ArrowDown':
      return { type: 'row', step: 1 }
    case 'ArrowUp':
      return { type: 'row', step: -1 }
    case 'PageDown':
      return { type: 'expiration', step: 1 }
    case 'PageUp':
      return { type: 'expiration', step: -1 }
    default:
      return null
  }
}

/** The pick after a move: a row (↓ the next lower strike) stops at the ends; another expiration keeps the strike, or the nearest one. */
export function movePick(
  chain: ManualChain,
  pick: Pick,
  move: ChainMove,
  sort: ChainSort = 'strike',
): Pick {
  const expirations = chain.expirations
  if (move.type === 'row') {
    const rows = sortedRows(expirations[pick.expiration]?.contracts ?? [], sort)
    const at = rows.findIndex((c) => c.con_id === pick.conId)
    const next = rows[Math.min(Math.max(at + move.step, 0), rows.length - 1)]
    return next ? { ...pick, conId: next.con_id } : pick
  }
  const target = Math.min(Math.max(pick.expiration + move.step, 0), expirations.length - 1)
  if (target === pick.expiration) return pick
  const strike = pickedContract(chain, pick)?.strike ?? chain.spot
  const nearest = [...listed(expirations[target].contracts)].sort(
    (a, b) => Math.abs(a.strike - strike) - Math.abs(b.strike - strike),
  )[0]
  return nearest ? { expiration: target, conId: nearest.con_id } : pick
}

/** The contract a pick names, null if it's not in that expiration. */
export function pickedContract(chain: ManualChain, pick: Pick): ChainContract | null {
  return chain.expirations[pick.expiration]?.contracts.find((c) => c.con_id === pick.conId) ?? null
}

/** A quote for the table: two decimals, `--` for none. */
export function formatQuote(value: number): string {
  return value > 0 ? value.toFixed(2) : '--'
}

/** An expiration's tab: `Oct 22`. */
export function expirationLabel(expiration: string): string {
  return EXPIRY.format(new Date(`${expiration}T00:00:00Z`))
}

/** The live quote of the instrument (`entry_quote` message). */
export type EntryQuote = {
  symbol: string
  con_id: number | null
  bid: number | null
  ask: number | null
  last: number | null
  mid: number | null
  subscribed: boolean
  stale: boolean
}

/** What the dialog quotes: the shares by their symbol, an option by its contract once it's known (null before). */
export function watchTarget(
  kind: OpenKind,
  symbol: string,
  conId: number | undefined,
): { symbol: string; con_id: number | null } | null {
  if (kind === 'call' || kind === 'put') return conId === undefined ? null : { symbol, con_id: conId }
  return { symbol, con_id: null }
}

/** Whether a quote is of what the dialog watches (a late one of the last instrument isn't). */
export function quoteIsOf(
  quote: EntryQuote | null,
  target: { symbol: string; con_id: number | null } | null,
): quote is EntryQuote {
  return (
    quote !== null &&
    target !== null &&
    quote.symbol === target.symbol.trim().toUpperCase() &&
    quote.con_id === target.con_id
  )
}

/**
 * The price an Open would take now, as the backend takes it: shares long
 * the ask, short the bid (else the last), an option the middle of its quote;
 * null with none or without market data.
 */
export function livePrice(kind: OpenKind, quote: EntryQuote | null): number | null {
  if (quote === null || !quote.subscribed) return null
  if (kind === 'call' || kind === 'put') return quote.mid
  return (kind === 'long' ? quote.ask : quote.bid) ?? quote.last
}

// Up to four decimals: a stock under $1 is quoted in hundredths of a cent
const QUOTE_MONEY = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
})

/**
 * The live bid, ask and spread for the dialog, apart so each has its color:
 * `$12.20`, `$12.22` and `$0.02 (0.16%)`, the percent of the middle of the
 * quote; null for what IB hasn't sent, and no spread without both sides.
 */
export function describeBidAsk(quote: EntryQuote | null): {
  bid: string | null
  ask: string | null
  spread: string | null
} {
  const bid = quote?.subscribed ? quote.bid : null
  const ask = quote?.subscribed ? quote.ask : null
  const price = (value: number | null) => (value === null ? null : QUOTE_MONEY.format(value))
  if (bid === null || ask === null) return { bid: price(bid), ask: price(ask), spread: null }
  // Rounded first: 12.22 - 12.2 is 0.02000000000000135
  const spread = Math.round((ask - bid) * 10_000) / 10_000
  const percent = (spread / ((bid + ask) / 2)) * 100
  return { bid: price(bid), ask: price(ask), spread: `${price(spread)} (${percent.toFixed(2)}%)` }
}

/** A price on the instrument's tick, as the backend rounds it. */
function onTick(price: number, tick: number): number {
  return Math.round(Math.round(price / tick) * tick * 100) / 100
}

/**
 * A leg's price: `percent` away from the entry (`direction` -1 under a long's,
 * the stop; 1 over it, the target; a short's the other way), on the tick.
 * null for no percent, or a price under one tick, which the backend refuses.
 */
export function legPrice(
  side: Side,
  entry: number,
  percent: number | null,
  direction: 1 | -1,
  tick: number,
): number | null {
  if (!percent) return null
  const price = onTick(entry * (1 + (direction * (side === 'long' ? 1 : -1) * percent) / 100), tick)
  return price < tick ? null : price
}

/** The dollars per share between the entry and the stop, without the subtraction's noise. */
function stopDistance(entry: number, stop: number): number {
  return Math.round(Math.abs(entry - stop) * 10_000) / 10_000
}

/** Whether the stop is at or past the entry, where it would fire at once. */
function stopIsWrong(side: Side, entry: number, stop: number): boolean {
  return side === 'long' ? stop >= entry : stop <= entry
}

/**
 * The Risk Quantity at an entry, as the backend works it out: the shares that
 * lose the Risk at the stop, cut to what the tighter cap pays for. 0 when the
 * Risk doesn't cover one, or (with `cap`) when a cap doesn't pay for one.
 */
export function riskQuantity(
  risk: number,
  entry: number,
  stop: number,
  caps: Caps,
): { quantity: number; cap: { by: Cap; dollars: number } | null } {
  return sizedByRisk(risk, stopDistance(entry, stop), entry, caps)
}

// The same for units (shares or contracts) that lose `loss` dollars each and cost `price`
function sizedByRisk(
  risk: number,
  loss: number,
  price: number,
  caps: Caps,
): { quantity: number; cap: { by: Cap; dollars: number } | null } {
  // Rounded first: 0.3 / 0.1 is 2.9999999999999996
  let quantity = Math.floor(Number((risk / loss).toFixed(6)))
  let cap: { by: Cap; dollars: number } | null = null
  for (const by of ['budget', 'buying_power', 'available_funds'] as const) {
    const dollars = caps[by]
    if (dollars == null) continue
    const pays = Math.max(Math.floor(dollars / price), 0)
    if (pays < quantity) {
      quantity = pays
      cap = { by, dollars }
    }
  }
  return { quantity, cap }
}

// Whether the underlying is at or past an option's Underlying stop, where it would fire at once:
// a call loses as it falls, a put as it rises
function underlyingProblem(preview: OpenPreview): string | null {
  const { underlying_stop: stop, spot, option } = preview
  if (stop == null || spot == null || !option) return null
  return underlyingStopProblem(preview.symbol, stop, spot, option.right === 'P')
}

/** Why an Underlying stop can't be at that price with its underlying at `spot`, in the backend's words; null if it can. */
export function underlyingStopProblem(symbol: string, stop: number, spot: number, put: boolean): string | null {
  if (put ? stop > spot : stop < spot) return null
  return `${symbol}: underlying stop ${formatDollars(stop)} must be ${put ? 'above' : 'below'} ${formatDollars(spot)} for a ${put ? 'put' : 'call'}`
}

/** The backend's rule of an option's take profit at a price of its underlying: past it, on the profit side. */
export function underlyingTargetProblem(symbol: string, target: number, spot: number, put: boolean): string | null {
  if (put ? target < spot : target > spot) return null
  return `${symbol}: underlying target ${formatDollars(target)} must be ${put ? 'below' : 'above'} ${formatDollars(spot)}`
}

function tooPoor(cap: { by: Cap; dollars: number }, unit: string, entry: number): string {
  return `${CAP_NAMES[cap.by].replace(/^b/, 'B')} ${formatDollars(cap.dollars)} can't afford one ${unit} at ${formatDollars(entry)}`
}

// Why the Risk gives no contract, or can't size them
function contractsProblem(preview: OpenPreview): string | null {
  const { loss_per_contract: loss } = preview
  if (preview.sized_by !== 'risk' || loss == null) return null
  if (loss <= 0) return 'A contract loses nothing at its stop: type a quantity to size the order'
  if (preview.quantity > 0) return null
  if (preview.cap) return tooPoor(preview.cap, 'contract', preview.entry)
  return `The Risk can't cover one contract: it loses ${formatDollars(loss)} at its stop`
}

// A future's: the stop or a typed take profit on the wrong side of the entry, or a live price that leaves no
// contract the Risk covers or a cap pays for
function futureProblem(preview: OpenPreview): string | null {
  const wrong = legProblem(preview)
  if (wrong || preview.quantity > 0) return wrong
  const { cap, margin_per_contract: margin, loss_per_contract: loss } = preview
  if (cap && margin != null) {
    const name = CAP_NAMES[cap.by]
    return `${name[0].toUpperCase()}${name.slice(1)} ${formatDollars(cap.dollars)} can’t afford one contract: its margin is ${formatDollars(margin)}`
  }
  return loss == null ? null : `The Risk can’t cover one contract: it loses ${formatDollars(loss)} at its stop`
}

// The stop, or a typed take profit, on the wrong side of the entry
function legProblem(preview: OpenPreview): string | null {
  const { side, entry, stop_loss: stop, take_profit_price: target = null } = preview
  if (stop !== null && stopIsWrong(side, entry, stop))
    return `Stop ${formatDollars(stop)} must be ${side === 'long' ? 'below' : 'above'} the entry ${formatDollars(entry)} for a ${side}`
  if (target !== null && (side === 'long' ? target <= entry : target >= entry))
    return `Take profit ${formatDollars(target)} must be ${side === 'long' ? 'above' : 'below'} the entry ${formatDollars(entry)} for a ${side}`
  return null
}

/**
 * Why an Open can't go at the live prices, though the backend took the ones
 * it previewed: of shares, the stop or a typed take profit on the wrong side
 * of the entry, a Risk that no longer gives a share, or a take profit under
 * one tick; of an option, the underlying past its Underlying stop or a Risk
 * that no longer gives a contract. null if it can.
 */
export function liveProblem(preview: OpenPreview): string | null {
  if (preview.future) return futureProblem(preview)
  if (preview.option) return underlyingProblem(preview) ?? contractsProblem(preview)
  const { entry, stop_loss: stop } = preview
  const wrong = legProblem(preview)
  if (wrong) return wrong
  if (stop === null) return null
  if (preview.quantity <= 0) {
    if (preview.cap) return tooPoor(preview.cap, 'share', entry)
    return `The Risk can't cover one share: its stop is ${formatDollars(stopDistance(entry, stop))} away`
  }
  if (preview.take_profit_multiple && preview.take_profit === null)
    return `Take profit of ${preview.take_profit_multiple}× the stop distance falls under $0.01: bring the stop closer`
  return null
}

/**
 * The preview with the live price in place of its entry (an option's on its
 * tick, as the backend takes it), its cost and its legs worked out again.
 * Of shares (spec 51), a typed stop stays where it is, as a typed take
 * profit does (spec 67), and the quantity the Risk sized, the target at a multiple of the stop distance and the loss at
 * the stop follow the entry.
 */
export function withLivePrice(preview: OpenPreview, price: number | null): OpenPreview {
  if (price === null) return preview
  const entry = preview.option ? onTick(price, preview.tick) : price
  return entry === preview.entry ? preview : repriced(preview, price)
}

// Dollars to the cent, half a one up; rounded first, since 0.4 × 0.3 × 100 is 12.000000000000002
function toCents(dollars: number): number {
  return Math.round(Number((dollars * 100).toFixed(6))) / 100
}

/**
 * The preview of an option (its entry live already, `withLivePrice`) with its
 * contract's delta and its underlying's price as they are now (null for one
 * not heard: the preview's stays), and what it loses and the quantity the Risk
 * sized worked out again, as the backend does: a contract loses its delta by
 * the distance to the Underlying stop, never over the premium, or what the
 * premium's stop loses, or else all of it. Shares have none of it.
 */
export function withLiveOption(preview: OpenPreview, spot: number | null, delta: number | null): OpenPreview {
  if (!preview.option) return preview
  const { entry, risk, caps, underlying_stop: stop = null } = preview
  const option = { ...preview.option, delta: delta === null ? preview.option.delta : Number(delta.toFixed(4)) }
  const at = stop === null ? null : (spot ?? preview.spot ?? null)
  const loss =
    stop !== null && at !== null
      ? toCents(Math.min(Math.abs(option.delta) * stopDistance(at, stop), entry) * 100)
      : toCents((entry - (preview.stop_loss ?? 0)) * 100)
  const live = { ...preview, option, spot: at, loss_per_contract: loss }
  const price = toCents(entry * 100)
  let { quantity, cap } = preview
  // Past its stop, or losing nothing, there's no loss to size it by: `liveProblem` says so
  if (preview.sized_by === 'risk' && risk?.dollars != null && caps && loss > 0 && underlyingProblem(live) === null)
    ({ quantity, cap } = sizedByRisk(risk.dollars, loss, price, caps))
  return {
    ...live,
    quantity,
    cap,
    cost: toCents(quantity * price),
    loss_at_stop: stop === null && preview.stop_loss === null ? null : toCents(quantity * loss),
  }
}

/** As `withLivePrice`, worked out again even at the preview's own entry: a typed price may have moved. */
export function repriced(preview: OpenPreview, price: number): OpenPreview {
  const entry = preview.option ? onTick(price, preview.tick) : price
  const { side, tick, risk, caps, take_profit_multiple: multiple } = preview
  const { future } = preview
  const multiplier = future ? future.multiplier : preview.option ? 100 : 1
  const stop = preview.stop_price ?? legPrice(side, entry, preview.stop_loss_percent, -1, tick)
  const distance = stop === null ? null : stopDistance(entry, stop)
  const typed = preview.take_profit_price ?? null
  let target = typed ?? legPrice(side, entry, preview.take_profit_percent, 1, tick)
  if (typed === null && multiple && distance !== null) {
    const price = onTick(entry + (side === 'long' ? 1 : -1) * multiple * distance, tick)
    target = price < tick ? null : price
  }
  let { quantity, cap } = preview
  // With the stop on the wrong side there's no distance to size it by: `liveProblem` says so
  // (an option's is sized by `withLiveOption`, which knows its underlying and its delta)
  if (!preview.option && preview.sized_by === 'risk' && risk?.dollars != null && caps && stop !== null && !stopIsWrong(side, entry, stop))
    ({ quantity, cap } = riskQuantity(risk.dollars, entry, stop, caps))
  const cost = toCents(quantity * entry * multiplier)
  if (future) return repricedFuture(preview, { entry, stop, target, each: distance === null ? null : toCents(distance * multiplier) })
  return {
    ...preview,
    entry,
    quantity,
    cost,
    stop_loss: stop,
    take_profit: target,
    ...(preview.option || preview.sized_by === undefined
      ? {}
      : { cap, loss_at_stop: distance === null ? null : Math.round(quantity * distance * 100) / 100 }),
  }
}

// A future's live preview (spec 72): a contract loses its distance to the stop by the multiplier, and what the
// Risk or the Budget sized follows it, capped as the backend caps it, with its margin and commissions
function repricedFuture(
  preview: OpenPreview,
  { entry, stop, target, each }: { entry: number; stop: number | null; target: number | null; each: number | null },
): OpenPreview {
  const { side, risk, caps, sized_by: by, margin_per_contract: margin = null, commission_per_contract: fee = null } = preview
  let { quantity, cap } = preview
  // With the stop on the wrong side there's no loss to size it by: `liveProblem` says so
  if (by !== 'typed' && caps && each !== null && stop !== null && !stopIsWrong(side, entry, stop)) {
    const applying = margin === null ? {} : caps
    if (by === 'risk' && risk?.dollars != null) ({ quantity, cap } = sizedByRisk(risk.dollars, each, margin ?? 0, applying))
    else if (by === 'budget' && margin !== null && caps.budget != null) {
      // The Budget sizes it: only the available funds cap it
      const pays = Math.max(Math.floor(caps.budget / margin), 0)
      const funds = caps.available_funds == null ? pays : Math.max(Math.floor(caps.available_funds / margin), 0)
      quantity = Math.min(pays, funds)
      cap = funds < pays ? { by: 'available_funds', dollars: caps.available_funds! } : pays === 0 ? { by: 'budget', dollars: caps.budget } : null
    }
  }
  const notional = toCents(quantity * entry * preview.future!.multiplier)
  return {
    ...preview,
    entry,
    quantity,
    cap,
    cost: notional,
    notional,
    stop_loss: stop,
    take_profit: target,
    loss_per_contract: each,
    loss_at_stop: each === null ? null : toCents(quantity * each),
    margin: margin === null ? null : toCents(quantity * margin),
    commission: fee === null ? null : toCents(quantity * fee),
  }
}
