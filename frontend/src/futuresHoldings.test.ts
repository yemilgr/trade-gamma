// A futures holding in the page (spec 72, ticket 02): its month, its contracts, its tick and its multiplier.

import { describe, expect, test } from 'vitest'
import { breakEvenDisabled, breakEvenPlan, closeQuestion, instrumentName, orderPrice } from './account.ts'
import { marksOf, type FillMark } from './fillMarks.ts'
import { fillText } from './orderNotices.ts'
import { resizeOf, unitOf } from './orderQuantity.ts'
import { bracketDisabled } from './pendingBracket.ts'
import { barAt, protectionOf, trailDistance } from './protectiveOrders.ts'
import { onTick } from './tick.ts'
import type { AccountMessage, OrderRow, PositionRow } from './types.ts'

const MONTH = { contract_month: '202612', multiplier: 2, tick: 0.25 }

function held(overrides: Partial<PositionRow> = {}): PositionRow {
  return {
    symbol: 'MNQ', sec_type: 'FUT', underlying: 'MNQ1!', expiry: null, strike: null, right: null, ...MONTH,
    id: 501, qty: 2, avg_price: 25000, cost: 100_000, market_value: 100_400,
    unrealized: 400, unrealized_pct: 0.4, realized: 0, realized_pct: null,
    ...overrides,
  }
}

function order(overrides: Partial<OrderRow> = {}): OrderRow {
  return {
    symbol: 'MNQ', sec_type: 'FUT', underlying: 'MNQ1!', expiry: null, strike: null, right: null, ...MONTH,
    con_id: 501, id: 7, order_id: 7, parent_id: null, oca_group: null, side: 'SELL', qty: 2, remaining: 2,
    type: 'STP', limit: null, stop: 24_900, trail_amount: null, trail_percent: null, tif: 'GTC',
    status: 'Submitted', modifiable: true, resizable: true, underlying_stop: null,
    ...overrides,
  } as OrderRow
}

const mark = (sec_type: string, symbol: string): FillMark => ({
  id: `${sec_type}:${symbol}`, con_id: 1, symbol, sec_type, expiry: null, strike: null, right: null,
  action: 'BUY', shares: 1, price: 100, time: 0,
})

describe('the name of a futures month', () => {
  test('two months of a product are told apart', () => {
    expect(instrumentName(held())).toBe('MNQ Dec26')
    expect(instrumentName(held({ contract_month: '202703' }))).toBe('MNQ Mar27')
    expect(closeQuestion(held(), 100)).toBe('Close 2 MNQ Dec26 at market?')
  })

  test('it is the root alone until IB has said which month', () => {
    expect(instrumentName(held({ contract_month: null }))).toBe('MNQ')
  })
})

test('a fill says which month was bought', () => {
  const fill = {
    type: 'order_filled' as const, order_id: 1, symbol: 'MNQ', sec_type: 'FUT', underlying: 'MNQ1!', expiry: null,
    strike: null, right: null, contract_month: '202612', action: 'SELL' as const, shares: 2, price: 25_000.25,
  }
  expect(fillText(fill)).toBe('Sold 2 MNQ Dec26 @ 25,000.25')
})

test('the finest ticks are kept whole', () => {
  expect(onTick(103.0039, { index: false, tick: 0.00390625 })).toBe(103.00390625)
  expect(onTick(0.00651251, { index: false, tick: 0.0000005 })).toBe(0.0065125)
})

test('a futures order counts contracts', () => {
  const account = { available: true, stale: false, positions: [held()], orders: [order()] } as unknown as AccountMessage
  expect(unitOf(resizeOf(7, account)!)).toBe('Contracts')
})

test('a trailing stop on another month does not disable the break-even of this one', () => {
  const trail = order({ type: 'TRAIL', trail_amount: 50, con_id: 502, contract_month: '202703' })
  expect(breakEvenDisabled(held(), [trail])).toBeNull()
  expect(breakEvenDisabled(held(), [{ ...trail, con_id: 501 }])).toBe('Already trailing')
})

test('prices show the decimals of a finer tick than a cent', () => {
  const zn = order({ symbol: 'ZN', tick: 0.015625, stop: 110.03125 })
  expect(orderPrice(zn)).toBe('110.03125')
  expect(orderPrice(order())).toBe('24,900.00')
  const preview = { eligible: true, reason: null, break_even: 110.03125, quantity: 2, last: 110.5, action: 'create' as const }
  expect(breakEvenPlan('stop', preview).lines[0]).toBe('Break-even 110.03125')
})

describe('protecting a futures holding', () => {
  // 25,000 and $400 of profit over 2 contracts of $2 a point: 100 points up
  const protection = protectionOf(held(), 'MNQ Dec26')!

  test('its market price counts the multiplier', () => {
    expect(protection.last).toBe(25_100)
  })

  test('the bar lands on the tick', () => {
    expect(barAt('stop', 24_960.13, protection)).toMatchObject({ price: 24_960.25, valid: true })
    expect(barAt('stop', 25_100, protection).valid).toBe(false)
    expect(barAt('stop', 25_099.75, protection).valid).toBe(true)
    expect(trailDistance(25_000, protection)).toBe(100)
  })

  test('there is none until IB has given its tick', () => {
    expect(protectionOf(held({ tick: null, multiplier: null }), 'MNQ')).toBeNull()
  })
})

test('a Bracket is not offered: the chart does not draw a futures holding yet', () => {
  expect(bracketDisabled(held(), [])).toBe('Not available on a future yet')
})

test('a stock and a future of the same symbol do not share their fill marks', () => {
  const stock = mark('STK', 'ES')
  const future = mark('FUT', 'ES')
  expect(marksOf([stock, future], { kind: 'ticker', symbol: 'ES' })).toEqual([stock])
  expect(marksOf([stock, future], { kind: 'ticker', symbol: 'ES1!' })).not.toContain(stock)
})
