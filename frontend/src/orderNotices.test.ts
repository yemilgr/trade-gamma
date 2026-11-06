import { describe, expect, test } from 'vitest'
import {
  dismissRejection,
  isOrderRejected,
  rejectionText,
  rejectionsAfter,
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

describe('isOrderRejected', () => {
  test('tells the backend message from the others', () => {
    expect(isOrderRejected(rejected())).toBe(true)
    expect(isOrderRejected({ type: 'settings' })).toBe(false)
  })
})
