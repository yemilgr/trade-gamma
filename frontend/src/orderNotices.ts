// IB's rejections of orders this app sent, as the top bar's notices (spec 25)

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
