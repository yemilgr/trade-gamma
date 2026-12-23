// A futures holding in the page (spec 72, ticket 02): its month, its contracts, its tick and its multiplier.

import { describe, expect, test } from 'vitest'
import { breakEvenDisabled, breakEvenPlan, closeQuestion, heldPosition, instrumentName, orderPrice } from './account.ts'
import { DEFAULTS, distanceOf, readRemembered } from './bracket.ts'
import { marksOf, type FillMark } from './fillMarks.ts'
import { fillText } from './orderNotices.ts'
import { heldEntry, lineLabel, priceDrag, tickerLines } from './orderLines.ts'
import { resizeOf, unitOf } from './orderQuantity.ts'
import { bracketDisabled, chartShows, legViews, openPending, syncPending } from './pendingBracket.ts'
import { armRefusal, barAt, holdingOf, protectionOf, trailDistance } from './protectiveOrders.ts'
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

test('a Bracket is offered on the followed month alone', () => {
  expect(bracketDisabled(held({ followed: true }), [])).toBeNull()
  expect(bracketDisabled(held({ followed: false }), [])).toBe('The chart of MNQ1! follows another month')
  expect(bracketDisabled(held(), [])).toBe('The front month of MNQ1! is not known yet')
})

test('a stock and a future of the same symbol do not share their fill marks', () => {
  const stock = mark('STK', 'ES')
  const future = mark('FUT', 'ES')
  expect(marksOf([stock, future], { kind: 'ticker', symbol: 'ES' })).toEqual([stock])
  expect(marksOf([stock, future], { kind: 'ticker', symbol: 'ES1!' })).toEqual([future])
})

describe('the chart of a continuous future draws the month it follows (spec 72, ticket 05)', () => {
  const followed = held({ followed: true })
  const old = held({ id: 502, followed: false, contract_month: '202609', qty: -1 })
  const stock = held({ id: 9, sec_type: 'STK', symbol: 'MNQ', underlying: 'MNQ', multiplier: undefined, tick: undefined })
  const account = (positions: PositionRow[], orders: OrderRow[] = []) =>
    ({ available: true, stale: false, mode: 'paper', positions, orders }) as unknown as AccountMessage

  test('the holding, by the conId of that month', () => {
    const both = account([old, stock, followed])
    expect(holdingOf(both, null, 'MNQ1!')).toBe(followed)
    expect(heldPosition(both, null, 'MNQ1!')).toBe(followed)
    expect(heldEntry(null, 'MNQ1!', both)).toEqual({ price: 25_000, long: true })
    expect(holdingOf(both, null, 'MNQ')).toBe(stock)
  })

  test('with only the old one there is nothing on the chart', () => {
    const left = account([old], [order({ con_id: 502, followed: false })])
    expect(holdingOf(left, null, 'MNQ1!')).toBeUndefined()
    expect(heldPosition(left, null, 'MNQ1!')).toBeNull()
    expect(heldEntry(null, 'MNQ1!', left)).toBeNull()
    expect(tickerLines('MNQ1!', left)).toEqual([])
    expect(armRefusal('stop', true, protectionOf(holdingOf(left, null, 'MNQ1!'), 'MNQ1!'))).toBe('There is no holding here to place a stop on')
  })

  test('its orders are lines on the tick, in points and dollars with the multiplier', () => {
    const lines = tickerLines('MNQ1!', account([followed], [order({ followed: true, stop: 24_960 }), order({ id: 8, con_id: 502, followed: false })]))
    expect(lines.map((line) => line.id)).toEqual([7])
    expect(lineLabel(lines[0], 24_960)).toBe('STP 24,960.00 · −40.00 pts · −$160 · 2')
    expect(priceDrag(lines[0], 24_960.13).price).toBe(24_960.25)
    expect(lines[0].range.max).toBe(24_999.75)
  })

  test('an order that closes nothing has no points', () => {
    const entry = order({ followed: true, side: 'BUY', type: 'LMT', stop: null, limit: 24_990 })
    const [line] = tickerLines('MNQ1!', account([followed], [entry]))
    expect(lineLabel(line, 24_990)).toBe('LMT 24,990.00 · 2')
  })

  test('the bar says points and dollars for the whole holding', () => {
    const protection = protectionOf(followed, 'MNQ Dec26')!
    expect(barAt('stop', 24_960, protection).label).toBe('STOP 24,960.00 · −40.00 pts · −$160')
    expect(barAt('take_profit', 25_200, protection).label).toBe('TP 25,200.00 · +200.00 pts · +$800')
  })

  test('a pending Bracket is of the ticker, at the distances kept for futures, in points', () => {
    const preview = { eligible: true, quantity: 2, tick: 0.25, option: false, average: 25_000, last: 25_010, stop: null, take_profit: null, trailing: false, stop_eligible: true, reason: null }
    const { pending } = openPending({ position: followed, preview, orders: [], distances: DEFAULTS })
    expect(pending!.symbol).toBe('MNQ1!')
    // 0.15% and 0.30% of 25,000
    expect(pending!.legs).toEqual({ stop: 24_962.5, take_profit: 25_075 })
    expect(legViews(pending!).map((leg) => leg.label)).toEqual([
      'SL 24,962.50 · −37.50 pts · −$150',
      'TP 25,075.00 · +75.00 pts · +$300',
    ])
    expect(chartShows(pending!, { contract: null, symbol: 'MNQ1!', session: null })).toBe(true)
    // Dropped once the future rolls
    expect(syncPending(pending!, account([{ ...followed, followed: false }]))).toBeNull()
  })

  test('the distances of futures are kept apart, to two decimals of a percent', () => {
    expect(DEFAULTS.future).toEqual({ stop: 0.15, take_profit: 0.3 })
    expect(DEFAULTS.share).toEqual({ stop: 5, take_profit: 10 })
    expect(readRemembered({ future: { stop: 0.25 } }).future).toEqual({ stop: 0.25, take_profit: 0.3 })
    const ctx = { long: true, size: 1, multiplier: 2, average: 25_000, last: 25_000, tick: 0.25, option: false, future: true }
    expect(distanceOf('stop', 24_962.5, ctx)).toBe(0.15)
    expect(distanceOf('stop', 23_750, { ...ctx, future: false })).toBe(5)
  })
})
