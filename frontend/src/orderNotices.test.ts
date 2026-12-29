import { describe, expect, test } from 'vitest'
import {
  delayToast,
  dismissRejection,
  entryCancelledToast,
  isEntryCancelled,
  fillText,
  fillToast,
  isOrderDelayed,
  isOrderFilled,
  isOrderRejected,
  rejectionText,
  rejectionToast,
  rejectionsAfter,
  shownByDialog,
  type OrderFilledMessage,
  type OrderRejectedMessage,
} from './orderNotices.ts'

const rejected = (over: Partial<OrderRejectedMessage> = {}): OrderRejectedMessage => ({
  type: 'order_rejected',
  order_id: 41,
  symbol: 'SPY',
  action: 'BUY',
  code: 201,
  message: 'Order rejected - reason: Insufficient margin',
  ...over,
})

describe('rejectionText', () => {
  test("names the order and IB's reason", () => {
    expect(rejectionText(rejected())).toBe(
      'IB rejected BUY SPY: Order rejected - reason: Insufficient margin (201)',
    )
  })
})

describe('delayToast', () => {
  test("says the order isn't working yet and why, once for a whole Bracket", () => {
    const delay = { ...rejected(), type: 'order_delayed' as const, code: 399, message: 'Held until 09:30' }

    expect(isOrderDelayed(delay)).toBe(true)
    expect(isOrderDelayed(rejected())).toBe(false)
    expect(delayToast(delay)).toEqual({
      key: 'delayed:SPY:399',
      kind: 'error',
      text: 'BUY SPY is not working yet: Held until 09:30 (399)',
    })
  })
})

describe('rejectionsAfter', () => {
  test('keeps each rejection until it is dismissed, newest last', () => {
    const first = rejected()
    const second = rejected({ order_id: 42 })
    expect(rejectionsAfter(rejectionsAfter([], first), second)).toEqual([first, second])
  })

  test('shows the same rejection of an order once', () => {
    expect(rejectionsAfter([rejected()], rejected())).toEqual([rejected()])
  })
})

describe('dismissRejection', () => {
  test('drops that one and leaves the rest', () => {
    const other = rejected({ order_id: 42 })
    expect(dismissRejection([rejected(), other], rejected())).toEqual([other])
  })
})

describe('shownByDialog', () => {
  test("is the Open dialog's own refusal while one is open for the ticker", () => {
    expect(shownByDialog(rejected(), 'SPY')).toBe(true)
  })

  test('is not with no dialog open or one for another ticker', () => {
    expect(shownByDialog(rejected(), null)).toBe(false)
    expect(shownByDialog(rejected(), 'QQQ')).toBe(false)
  })
})

describe('isOrderRejected', () => {
  test('tells the backend message from the others', () => {
    expect(isOrderRejected(rejected())).toBe(true)
    expect(isOrderRejected({ type: 'settings' })).toBe(false)
  })
})

describe('fills', () => {
  const filled = (over: Partial<OrderFilledMessage> = {}): OrderFilledMessage => ({
    type: 'order_filled',
    order_id: 41,
    symbol: 'SPY',
    sec_type: 'STK',
    underlying: 'SPY',
    expiry: null,
    strike: null,
    right: null,
    action: 'BUY',
    shares: 10,
    price: 598.42,
    ...over,
  })

  test('say what was bought or sold, how many and at what price', () => {
    expect(fillText(filled())).toBe('Bought 10 SPY @ 598.42')
    expect(fillText(filled({ action: 'SELL', trailing: true }))).toBe('Trailing stop filled: sold 10 SPY @ 598.42')
    expect(
      fillText(
        filled({
          symbol: 'QQQ',
          sec_type: 'OPT',
          expiry: '20261106',
          strike: 670,
          right: 'C',
          action: 'SELL',
          shares: 1,
          price: 1.73,
        }),
      ),
    ).toBe('Sold 1 QQQ 06 Nov 26 670 C @ 1.73')
  })

  test('are info popups, each one apart', () => {
    expect(fillToast(filled(), 0).kind).toBe('info')
    expect(fillToast(filled(), 0).key).not.toBe(fillToast(filled(), 1).key)
    expect(isOrderFilled(filled())).toBe(true)
    expect(isOrderFilled(rejected())).toBe(false)
  })

  test('and a rejection is an error popup', () => {
    expect(rejectionToast(rejected())).toEqual({
      key: 'rejected:41:201',
      kind: 'error',
      text: 'IB rejected BUY SPY: Order rejected - reason: Insufficient margin (201)',
    })
  })
})

describe('a waiting entry the backend cancelled', () => {
  const cancelled = {
    type: 'entry_cancelled' as const,
    order_id: 7,
    symbol: 'SPY',
    reason: 'stop' as const,
    text: 'Cancelled the waiting entry to buy 10 SPY: reached its stop at 96.00 before the entry',
  }

  test('is a popup with its reason, not an error', () => {
    expect(isEntryCancelled(cancelled)).toBe(true)
    expect(isEntryCancelled({ type: 'order_rejected' })).toBe(false)
    expect(entryCancelledToast(cancelled)).toEqual({ key: 'entry_cancelled:7', kind: 'info', text: cancelled.text })
  })
})
