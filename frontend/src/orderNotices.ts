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
  action: 'BUY' | 'SELL'
  shares: number
  price: number
}

export function isOrderFilled(message: { type: string }): message is OrderFilledMessage {
  return message.type === 'order_filled'
}

/** The popup's text, in English: `Bought 10 SPY @ 598.42`, `Sold 1 QQQ 06 Nov 26 670 C @ 1.73`. */
export function fillText(fill: OrderFilledMessage): string {
  const verb = fill.action === 'BUY' ? 'Bought' : 'Sold'
  return `${verb} ${formatQty(fill.shares)} ${instrumentName(fill)} @ ${formatPrice(fill.price)}`
}

/** The fill as a popup; `serial` tells apart the fills of one order that come apart. */
export function fillToast(fill: OrderFilledMessage, serial: number): Toast {
  return { key: `filled:${fill.order_id}:${serial}`, kind: 'info', text: fillText(fill) }
}
