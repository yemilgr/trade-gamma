// Entering from a drawn position (spec 75): the buttons its bar offers, which drawings have an entry
// waiting at IB, and the pending Open that follows its drawing. Pure.

import type { Position } from './drawings.ts'
import { futureOpenRefusal, isContinuous } from './futures.ts'
import { INDICES } from './launcher.ts'
import { legsOf, type PendingOpen } from './pendingOpen.ts'
import type { DrawnPrices } from './openOrder.ts'
import { onTick } from './tick.ts'
import type { AccountMessage } from './types.ts'

const WAITING = 'An entry of this drawing is already waiting'

/** What the chart of a selected position says of where an Open could start. */
export type EnterOn = {
  // The ticker of the live chart, null on any other (a replay, a past session or profile, a contract's) or with none
  symbol: string | null
  // The drawn position's side: calls from a long, puts from a short
  kind: Position['kind']
  // The drawing has an entry waiting already
  waiting: boolean
}

/** What a button enters with: the ticker's shares or futures, or its options. */
export type EnterWith = 'underlying' | 'option'

/** A button of the bar: off with `reason`. */
export type EnterButton = { label: string; instrument: EnterWith; reason: string | null }

/** The buttons to enter from a position: none where nothing of it could be opened. */
export function enterButtons({ symbol, kind, waiting }: EnterOn): EnterButton[] {
  if (symbol === null) return []
  const future = isContinuous(symbol)
  if (future && futureOpenRefusal(symbol, false) !== null) return []
  const reason = waiting ? WAITING : null
  const underlying = (name: string): EnterButton => ({ label: `Enter with ${name}`, instrument: 'underlying', reason })
  // Options on futures aren't traded (spec 72), and an index has no shares
  if (future) return [underlying('futures')]
  const options: EnterButton = { label: `Enter with ${kind === 'long' ? 'calls' : 'puts'}`, instrument: 'option', reason }
  return symbol in INDICES ? [options] : [underlying('shares'), options]
}

/** Those prices of a drawing, on the cent, as the underlying's are. */
export function drawnPricesOf({ id, entry, stop, target }: Position): DrawnPrices {
  const cent = (price: number) => onTick(price, { index: false })
  return { id, entry: cent(entry), stop: cent(stop), target: cent(target) }
}

/** The ids of the drawings whose entry waits at IB, as the account's orders say. */
export function waitingDrawings(account: AccountMessage | null): ReadonlySet<string> {
  const orders = account?.available ? account.orders : []
  return new Set(orders.flatMap((order) => (order.drawing_id ? [order.drawing_id] : [])))
}

/**
 * The pending Open after its drawing as it is now: null once deleted, the same object while the
 * prices stand. While it is being sent nothing changes it.
 */
export function drawnFollows(pending: PendingOpen, drawing: Position | undefined): PendingOpen | null {
  const { drawn, typed, sending } = pending
  if (drawn === undefined || sending) return pending
  if (drawing === undefined) return null
  const { entry, stop, target } = drawing
  if (entry === drawn.entry && stop === typed.stop && target === typed.take_profit) return pending
  return { ...pending, drawn: { ...drawn, entry }, typed: legsOf(drawing), confirming: null }
}
