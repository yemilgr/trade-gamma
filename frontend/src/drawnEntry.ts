// Entering from a drawn position (spec 75): the buttons its bar offers, which drawings have an entry
// waiting at IB, and the pending Open that follows its drawing. Pure.

import type { Position } from './drawings.ts'
import { futureOpenRefusal, isContinuous } from './futures.ts'
import { INDICES } from './launcher.ts'
import { legsOf, type PendingOpen } from './pendingOpen.ts'
import type { AccountMessage } from './types.ts'

const WAITING = 'An entry of this drawing is already waiting'

/** What the chart of a selected position says of where an Open could start. */
export type EnterOn = {
  // The ticker of the live chart, null on any other (a replay, a past session or profile, a contract's) or with none
  symbol: string | null
  // The drawing has an entry waiting already
  waiting: boolean
}

/** A button of the bar: off with `reason`. */
export type EnterButton = { label: string; reason: string | null }

/** The buttons to enter from a position: none where nothing of it could be opened. */
export function enterButtons({ symbol, waiting }: EnterOn): EnterButton[] {
  if (symbol === null || symbol in INDICES) return []
  const future = isContinuous(symbol)
  if (future && futureOpenRefusal(symbol, false) !== null) return []
  return [{ label: future ? 'Enter with futures' : 'Enter with shares', reason: waiting ? WAITING : null }]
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
