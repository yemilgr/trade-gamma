// IB's rejections of orders this app sent and every fill of the account, as popups (spec 25)

import { formatPrice, formatQty, instrumentName } from './account.ts'
import type { Toast } from './toasts.ts'

export type OrderRejectedMessage = {
  type: 'order_rejected'
  order_id: number
  symbol: string
  action: string
  code: number
  message: string
}

export function isOrderRejected(message: { type: string }): message is OrderRejectedMessage {
  return message.type === 'order_rejected'
}

/** The notice's text, in English: the order and what IB said. */
export function rejectionText(rejection: OrderRejectedMessage): string {
  return `IB rejected ${rejection.action} ${rejection.symbol}: ${rejection.message} (${rejection.code})`
}

const same = (a: OrderRejectedMessage, b: OrderRejectedMessage) =>
  a.order_id === b.order_id && a.code === b.code

/** The notices with this rejection added, newest last; one already shown isn't again. */
export function rejectionsAfter(
  shown: OrderRejectedMessage[],
  rejection: OrderRejectedMessage,
): OrderRejectedMessage[] {
  return shown.some((s) => same(s, rejection)) ? shown : [...shown, rejection]
}

/**
 * Whether the Open dialog of `dialogSymbol` (null with none open) already
 * shows this rejection as the refusal of its own Confirm, the backend
 * answering with what IB's error says, so the top bar doesn't repeat it.
 */
export function shownByDialog(
  rejection: OrderRejectedMessage,
  dialogSymbol: string | null,
): boolean {
  return dialogSymbol !== null && rejection.symbol === dialogSymbol
}

export function dismissRejection(
  shown: OrderRejectedMessage[],
  rejection: OrderRejectedMessage,
): OrderRejectedMessage[] {
  return shown.filter((s) => !same(s, rejection))
}

/** The rejection as a popup: one per order and code. */
export function rejectionToast(rejection: OrderRejectedMessage): Toast {
  return {
    key: `rejected:${rejection.order_id}:${rejection.code}`,
    kind: 'error',
    text: rejectionText(rejection),
  }
}

/**
 * An order of this app IB took but won't work when it was meant to (spec 66):
 * held until the next open, or its outside-RTH mark ignored.
 */
export type OrderDelayedMessage = Omit<OrderRejectedMessage, 'type'> & { type: 'order_delayed' }

export function isOrderDelayed(message: { type: string }): message is OrderDelayedMessage {
  return message.type === 'order_delayed'
}

/** The delay as a popup: one per ticker and code, as IB says it of each order of a Bracket. */
export function delayToast(delay: OrderDelayedMessage): Toast {
  return {
    key: `delayed:${delay.symbol}:${delay.code}`,
    kind: 'error',
    text: `${delay.action} ${delay.symbol} is not working yet: ${delay.message} (${delay.code})`,
  }
}

/** A waiting entry the backend cancelled, its plan spoiled (spec 75): the price reached its stop or
 * its target first, the Daily Loss Limit is reached, or the Trading Brake stops the Opens (spec 80). */
export type EntryCancelledMessage = {
  type: 'entry_cancelled'
  order_id: number
  symbol: string
  reason: 'stop' | 'target' | 'daily_loss' | 'losing_streak' | 'open_limit'
  text: string
}

export function isEntryCancelled(message: { type: string }): message is EntryCancelledMessage {
  return message.type === 'entry_cancelled'
}

/** The cancel as a popup: one per entry. */
export function entryCancelledToast(cancelled: EntryCancelledMessage): Toast {
  return { key: `entry_cancelled:${cancelled.order_id}`, kind: 'info', text: cancelled.text }
}

/** A fill of the account, one per order (its pieces together), as the backend sends it. */
export type OrderFilledMessage = {
  type: 'order_filled'
  order_id: number
  symbol: string
  sec_type: string
  underlying: string | null
  expiry: string | null
  strike: number | null
  right: string | null
  // A future's month (202612), null if IB hadn't said it
  contract_month?: string | null
  action: 'BUY' | 'SELL'
  shares: number
  price: number
  // It was a Managed Trail's stop (spec 74)
  trailing?: boolean
}

export function isOrderFilled(message: { type: string }): message is OrderFilledMessage {
  return message.type === 'order_filled'
}

/** The popup's text, in English: `Bought 10 SPY @ 598.42`, `Sold 1 QQQ 06 Nov 26 670 C @ 1.73`. */
export function fillText(fill: OrderFilledMessage): string {
  const verb = fill.action === 'BUY' ? 'Bought' : 'Sold'
  const said = `${verb} ${formatQty(fill.shares)} ${instrumentName(fill)} @ ${formatPrice(fill.price)}`
  return fill.trailing ? `Trailing stop filled: ${said.charAt(0).toLowerCase()}${said.slice(1)}` : said
}

/** The fill as a popup; `serial` tells apart the fills of one order that come apart. */
export function fillToast(fill: OrderFilledMessage, serial: number): Toast {
  return { key: `filled:${fill.order_id}:${serial}`, kind: 'info', text: fillText(fill) }
}
