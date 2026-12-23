// Whether each recommendation still stands (spec 70), worked out from the
// price, its invalidation, the executions, the orders and the later cards, and
// never stored: a reload says the same. Pure.

import { invalidationText, type Card, type RecommendationCard, type Touched } from './companion.ts'
import type { Happened } from './companionEvents.ts'
import { PLAYBOOK } from './detectors.ts'
import type { FillMark } from './fillMarks.ts'
import { isContinuous, rootOf } from './futures.ts'
import type { Interval } from './interval.ts'
import { candleEnd, dayET, minuteET, timeET } from './time.ts'
import type { AccountMessage, Candle, OrderRow, PositionRow, TrailRow } from './types.ts'

export type CardState =
  | 'active'
  | 'taken'
  | 'invalidated'
  | 'expired'
  | 'superseded'
  | 'followed'
  | 'no longer applies'

export type StateFacts = {
  // ms
  now: number
  fills: readonly FillMark[]
  account: AccountMessage | null
  // The ticker's source chart's candles; null if no chart shows it live
  candlesOf: (symbol: string) => { candles: readonly Candle[]; interval: Interval } | null
  // Its daily ATR, and its last live price
  atr: (symbol: string) => number | null
  price: (symbol: string) => number | null
  // When each card's invalidation held (Unix seconds), by its id
  invalidated: ReadonlyMap<string, number>
  // The Managed Trails (spec 74): their moves are not the user's
  trails?: readonly Pick<TrailRow, 'con_id' | 'user_stop'>[]
}

type Account = { positions: readonly PositionRow[]; orders: readonly OrderRow[] }

// An execution of a ticker, with what was held of its contract before and after
// (signed); both null while the account isn't known
type Execution = { mark: FillMark; before: number | null; after: number | null }

// What ends a card's being active, and when (Unix seconds)
type End = [time: number, state: CardState]

const ENTRIES = { 'Open Long': 'long', 'Open Short': 'short' } as const
const ON_A_HOLDING = ['Take partial', 'Close', 'Move stop']
const STOP_TYPES = ['STP', 'STP LMT', 'TRAIL', 'TRAIL LIMIT']

// As the backend names a holding (companion_holdings.contract_name)
function contractName({ symbol, sec_type, expiry, strike, right }: FillMark | PositionRow): string {
  if (sec_type !== 'OPT') return sec_type === 'STK' ? `${symbol} shares` : `${symbol} ${sec_type}`
  const date = expiry ?? ''
  return `${symbol} ${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6)} ${strike} ${right}`
}

const ofTicker = (mark: FillMark, ticker: string) =>
  isContinuous(ticker) ? mark.sec_type === 'FUT' && mark.symbol === rootOf(ticker) : mark.symbol === ticker

// The ticker's executions of the day the instant (Unix seconds) is of, in order
function executionsOf(facts: StateFacts, account: Account | null, ticker: string, instant: number): Execution[] {
  const day = dayET(instant)
  const marks = facts.fills
    .filter((mark) => ofTicker(mark, ticker) && dayET(mark.time) === day)
    .sort((a, b) => a.time - b.time)
  const signed = (mark: FillMark) => (mark.action === 'BUY' ? mark.shares : -mark.shares)
  // What was held before the day's first is what is held now, less what they did
  const held = new Map<number, number>()
  if (account) {
    for (const mark of marks) {
      const now = account.positions.find((row) => row.id === mark.con_id)?.qty ?? 0
      held.set(mark.con_id, (held.get(mark.con_id) ?? now) - signed(mark))
    }
  }
  return marks.map((mark) => {
    const before = held.get(mark.con_id) ?? null
    const after = before === null ? null : before + signed(mark)
    if (after !== null) held.set(mark.con_id, after)
    return { mark, before, after }
  })
}

// Whether an execution opens, or adds to, a holding that gains in direction
function takes({ mark, before, after }: Execution, direction: 'long' | 'short'): boolean {
  const long = direction === 'long'
  const option = mark.sec_type === 'OPT'
  // An option is bought either way: a call for a long, a put for a short
  if (option && mark.right !== (long ? 'C' : 'P')) return false
  const sign = option || long ? 1 : -1
  if (mark.action !== (sign > 0 ? 'BUY' : 'SELL')) return false
  if (before === null || after === null) return mark.opens === true
  return after * sign > 0 && after * sign > before * sign
}

const reduces = ({ before, after }: Execution) =>
  before !== null && after !== null && before !== 0 && (Math.abs(after) < Math.abs(before) || after * before < 0)

const closes = ({ before, after }: Execution) => before !== null && after !== null && before !== 0 && after * before <= 0

/**
 * When the price was first more than margin from the entry, after the card was
 * made: the end of that candle, or now for the live price. The candle the card
 * falls in is judged by its close alone, the rest of it having come before.
 */
function movedAway(card: RecommendationCard, facts: StateFacts, entry: number): number | null {
  const atr = facts.atr(card.symbol)
  if (atr === null) return null
  const margin = PLAYBOOK.margin * atr + 1e-9
  const since = card.time / 1000
  const chart = facts.candlesOf(card.symbol)
  for (const candle of chart?.candles ?? []) {
    const end = candleEnd(candle.time, chart!.interval)
    if (end <= since) continue
    const [low, high] = candle.time >= since ? [candle.low, candle.high] : [candle.close, candle.close]
    if (high - entry > margin || entry - low > margin) return end
  }
  const price = facts.price(card.symbol)
  return price !== null && Math.abs(price - entry) > margin ? facts.now / 1000 : null
}

// N1's last hour for an entry, of the day the card is of
function cutoffOf(card: RecommendationCard): number {
  const since = Math.floor(card.time / 1000)
  return since - (since % 60) + (PLAYBOOK.closeMinute - minuteET(since)) * 60
}

function entryEnds(
  card: RecommendationCard,
  facts: StateFacts,
  account: Account | null,
  direction: 'long' | 'short',
): End[] {
  const ends: End[] = []
  const invalidated = facts.invalidated.get(card.id)
  if (invalidated !== undefined) ends.push([invalidated, 'invalidated'])
  const entry = card.entry ?? card.price
  const away = entry === null ? null : movedAway(card, facts, entry)
  if (away !== null) ends.push([away, 'expired'])
  const cutoff = Math.max(card.time / 1000, cutoffOf(card))
  if (facts.now / 1000 >= cutoff) ends.push([cutoff, 'expired'])
  const since = Math.floor(card.time / 1000)
  const taken = executionsOf(facts, account, card.symbol, since).find(
    (one) => one.mark.time >= since && takes(one, direction),
  )
  // First of all, so that it wins over what ended it in the same instant
  if (taken) ends.unshift([taken.mark.time, 'taken'])
  return ends
}

// Whether two cards can be of the same holding: one that names none is of any
const sameHolding = (a: string | null | undefined, b: string | null | undefined) => !a || !b || a === b

// Whether a stop of one of the holdings is within margin of the one the card
// proposes; one with no price was at the average, which isn't recorded. Of a
// trailed holding it is where the user last put the stop that counts
function stopMoved(card: RecommendationCard, facts: StateFacts, account: Account, held: PositionRow[]): boolean {
  const atr = facts.atr(card.symbol)
  const margin = atr === null ? 0.01 : PLAYBOOK.margin * atr
  return held.some((row) => {
    const proposed = card.stop ?? row.avg_price
    const reached = (price: number | null) => price !== null && Math.abs(price - proposed) <= margin + 1e-9
    const trail = facts.trails?.find((one) => one.con_id === row.id)
    if (trail) return reached(trail.user_stop)
    return account.orders.some((order) => {
      if (order.con_id !== row.id || order.side !== (row.qty > 0 ? 'SELL' : 'BUY')) return false
      const price = order.underlying_stop?.price ?? (STOP_TYPES.includes(order.type) ? order.stop : null)
      return reached(price)
    })
  })
}

function managementEnds(card: RecommendationCard, facts: StateFacts, account: Account | null): End[] {
  if (!account) return []
  const since = Math.floor(card.time / 1000)
  const held = account.positions.filter(
    (row) => row.underlying === card.symbol && row.qty !== 0 && sameHolding(card.holding, contractName(row)),
  )
  const later = executionsOf(facts, account, card.symbol, since).filter(
    (one) => one.mark.time >= since && sameHolding(card.holding, contractName(one.mark)),
  )
  const ends: End[] = []
  if (card.action === 'Move stop') {
    // An order says no time: a stop where it was proposed counts over what came after
    if (stopMoved(card, facts, account, held)) ends.push([since, 'followed'])
  } else {
    const done = later.find(card.action === 'Close' ? closes : reduces)
    if (done) ends.push([done.mark.time, 'followed'])
  }
  if (!held.length) ends.push([later.find(closes)?.mark.time ?? facts.now / 1000, 'no longer applies'])
  return ends
}

/**
 * The state of each card that has one, by its id: the entries and the actions
 * on a holding. A Wait and a reply in words have none.
 */
export function cardStates(cards: readonly Card[], facts: StateFacts): Map<string, CardState> {
  const account = facts.account?.available ? facts.account : null
  const recommended = cards.flatMap((card) => (card.kind === 'recommendation' ? [card] : []))
  const states = new Map<string, CardState>()
  for (const card of recommended) {
    const direction = ENTRIES[card.action as keyof typeof ENTRIES]
    const onAHolding = ON_A_HOLDING.includes(card.action)
    if (!direction && !onAHolding) continue
    const ends = direction ? entryEnds(card, facts, account, direction) : managementEnds(card, facts, account)
    // Said again, it is no older than what came in between
    const newer = recommended.filter(
      (other) =>
        other.symbol === card.symbol &&
        other.time > card.lastTime &&
        (direction || (ON_A_HOLDING.includes(other.action) && sameHolding(card.holding, other.holding))),
    )
    if (newer.length) ends.push([Math.min(...newer.map((other) => other.time)) / 1000, 'superseded'])
    // The first that happened; the sort keeps the order of those of one instant
    states.set(card.id, ends.sort((a, b) => a[0] - b[0])[0]?.[1] ?? 'active')
  }
  return states
}

// The holding the execution that took an entry opened, if it is still open:
// none once an execution since has closed it, whatever was bought again
function holdingTaken(card: RecommendationCard, facts: StateFacts, account: Account, direction: 'long' | 'short') {
  const since = Math.floor(card.time / 1000)
  const executions = executionsOf(facts, account, card.symbol, since)
  const at = executions.findIndex((one) => one.mark.time >= since && takes(one, direction))
  if (at < 0) return null
  const id = executions[at].mark.con_id
  if (executions.slice(at + 1).some((one) => one.mark.con_id === id && closes(one))) return null
  return account.positions.find((row) => row.id === id && row.qty !== 0) ?? null
}

/**
 * The wakes of S3 (spec 70): each taken entry whose invalidation held at since
 * (Unix seconds, when the companion was switched on) or later, its holding
 * still open. Its key is the card's, so every page and reload says it the same.
 * One waits for the candle after, so that the last one of the confirmation
 * candle that closed across is final.
 */
export function invalidationWakes(cards: readonly Card[], facts: StateFacts, since: number): Happened[] {
  const account = facts.account?.available && !facts.account.stale ? facts.account : null
  if (!account) return []
  const states = cardStates(cards, facts)
  return cards.flatMap((card) => {
    if (card.kind !== 'recommendation' || states.get(card.id) !== 'taken') return []
    const { id, symbol, action, rule, time } = card
    const held = facts.invalidated.get(id)
    const newest = facts.candlesOf(symbol)?.candles.at(-1)?.time ?? 0
    if (held === undefined || held < since || newest < held) return []
    const holding = holdingTaken(card, facts, account, ENTRIES[action as keyof typeof ENTRIES])
    if (!holding) return []
    const text =
      `S3: the ${action} (${rule}) of ${timeET(time / 1000)} ET, which ${contractName(holding)} took, ` +
      `was invalidated at ${timeET(held)} ET: ${invalidationText(card.invalidation)}`
    return [{ symbol, key: `invalidated:${id}`, text, once: true }]
  })
}

const seen = (card: Card) => (card.kind === 'recommendation' ? card.lastTime : card.time)

/**
 * The panel's two lists, the last seen first: the active ones (one not worked
 * out yet among them), and the rest, with those that have no state.
 */
export function panelCards(cards: readonly Card[], states: ReadonlyMap<string, CardState>) {
  const active = (card: Card) =>
    card.kind === 'recommendation' &&
    (card.action in ENTRIES || ON_A_HOLDING.includes(card.action)) &&
    (states.get(card.id) ?? 'active') === 'active'
  const sorted = [...cards].sort((a, b) => seen(b) - seen(a))
  return { now: sorted.filter(active), earlier: sorted.filter((card) => !active(card)) }
}

const OUTCOMES: Record<Touched, string> = {
  target: 'target first',
  stop: 'stop first',
  both: 'target and stop in one candle',
  neither: 'neither target nor stop',
}

/** The journal's outcome, as a card no longer active says it; null while unknown. */
export const outcomeLine = ({ firstTouch }: RecommendationCard): string | null =>
  firstTouch ? `Outcome: ${OUTCOMES[firstTouch]}` : null
