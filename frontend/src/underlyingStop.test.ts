import { describe, expect, test } from 'vitest'
import {
  armRefusal,
  barAt,
  nextArmed,
  protectConfirm,
  protectDetail,
  protectionOf,
  protectQuestion,
  sourceOf,
  refusalNotice,
  requestOf,
} from './protectiveOrders.ts'
import type { AccountMessage, OrderRow, PositionRow, ProtectPreview } from './types.ts'
import { openStopList, stopNow, stoppable, targetRefusal, underlyingProtectionOf } from './underlyingStop.ts'

const SHARES: PositionRow = {
  id: 1, symbol: 'TSLA', sec_type: 'STK', underlying: 'TSLA', expiry: null, strike: null, right: null,
  qty: 10, avg_price: 390, cost: 3900, market_value: 3980, unrealized: 80, unrealized_pct: 2,
  realized: null, realized_pct: null,
}
const CALL: PositionRow = { ...SHARES, id: 2, sec_type: 'OPT', expiry: '20261106', strike: 400, right: 'C', qty: 5, avg_price: 3, market_value: 1750 }
const PUT: PositionRow = { ...CALL, id: 3, strike: 396, right: 'P', qty: 2, market_value: 700 }

const order = (over: Partial<OrderRow>): OrderRow =>
  ({ id: 9, order_id: 9, parent_id: null, con_id: 2, symbol: 'TSLA', underlying: 'TSLA', side: 'SELL', type: 'STP', qty: 5, remaining: 5, stop: 2.1, ...over }) as OrderRow
const WATCHING = order({ type: 'MKT', stop: null, underlying_stop: { price: 396, above: false } })

const account = (positions: PositionRow[], orders: OrderRow[] = []) =>
  ({ available: true, positions, orders }) as unknown as AccountMessage
const on = (id: number, spot: number | null = 398, orders: OrderRow[] = []) =>
  underlyingProtectionOf(account([SHARES, CALL, PUT], orders), id, 'TSLA', spot)!

describe('stoppable', () => {
  test("a ticker's shares and the options bought on it, no others", () => {
    const other = { ...CALL, id: 4, symbol: 'SPY', underlying: 'SPY' }
    const sold = { ...CALL, id: 5, qty: -1 }
    const future = { ...SHARES, id: 6, sec_type: 'FUT', underlying: null }
    expect(stoppable(account([SHARES, CALL, PUT, other, sold, future]), 'TSLA')).toEqual([SHARES, CALL, PUT])
    expect(stoppable(null, 'TSLA')).toEqual([])
  })

  test('a list opens only with several to choose from', () => {
    expect(openStopList(account([CALL]), 'TSLA')).toBeNull()
    expect(openStopList(account([CALL, PUT, SHARES]), 'TSLA')).toMatchObject({ order: [1, 2, 3], selected: 1 })
  })

  test('says the stop each has now', () => {
    expect(stopNow(CALL, [])).toBe('No stop')
    expect(stopNow(CALL, [WATCHING])).toBe('Stop TSLA ≤ 396.00')
    expect(stopNow(CALL, [order({}), order({ id: 10, order_id: 10, type: 'LMT' })])).toBe('Stop 2.10')
    expect(stopNow(CALL, [order({ type: 'TRAIL' })])).toBe('Trailing stop')
    expect(stopNow(PUT, [WATCHING])).toBe('No stop')
  })
})

describe('the bar of an Underlying stop', () => {
  test("a call's goes under the ticker's price and a put's over it", () => {
    expect(barAt('underlying_stop', 396.004, on(2))).toMatchObject({ price: 396, valid: true, label: 'SL 396.00 · 5 × 400 C' })
    expect(barAt('underlying_stop', 400, on(2)).reason).toBe('TSLA: underlying stop $400.00 must be below $398.00 for a call')
    expect(barAt('underlying_stop', 398, on(2)).valid).toBe(false)
    expect(barAt('underlying_stop', 400, on(3))).toMatchObject({ valid: true, label: 'SL 400.00 · 2 × 396 P' })
    expect(barAt('underlying_stop', 396, on(3)).reason).toBe('TSLA: underlying stop $396.00 must be above $398.00 for a put')
  })

  test('says what it replaces before the click, and nothing when it moves its own', () => {
    // The stop first, whatever the account's order
    const pair = [order({ id: 10, order_id: 10, type: 'LMT' }), order({})]
    expect(barAt('underlying_stop', 396, on(2, 398, pair)).label).toBe('SL 396.00 · 5 × 400 C · replaces stop and take profit')
    const part = { ...WATCHING, remaining: 3 }
    expect(barAt('underlying_stop', 397, on(2, 398, [part])).label).toBe('SL 397.00 · 3 × 400 C')
  })

  test("an index option's is on the cent, not on the option's tick", () => {
    const spx = { ...CALL, symbol: 'SPX', underlying: 'SPX' }
    const protection = underlyingProtectionOf(account([spx]), 2, 'SPX', 5000)!
    expect(barAt('underlying_stop', 4990.12, protection).price).toBe(4990.12)
  })

  test("waits for the ticker's price, and is none for shares or another ticker", () => {
    expect(armRefusal('underlying_stop', true, on(2, null))).toBe('TSLA has no market price yet')
    expect(armRefusal('underlying_stop', true, on(2))).toBeNull()
    expect(on(1)).toBeNull()
    expect(underlyingProtectionOf(account([CALL]), 2, 'SPY', 398)).toBeNull()
  })

  test('its request is for the option, with the quantity held', () => {
    const bar = barAt('underlying_stop', 396, on(2))
    expect(on(2).id).toBe(2)
    expect(requestOf(bar, on(2))).toEqual({ kind: 'underlying_stop', price: 396, quantity: 5 })
    const wrong = barAt('underlying_stop', 400, on(2))
    expect(requestOf(wrong, on(2))).toBeNull()
    expect(refusalNotice(wrong, on(2))).toMatch(/^Couldn't place the underlying stop on TSLA .* 400 C: TSLA: /)
  })

  test("the stop's shortcut cancels it, another switches", () => {
    expect(nextArmed('underlying_stop', 'stop')).toBeNull()
    expect(nextArmed('underlying_stop', 'trail')).toBe('trail')
  })
})

describe('the LIVE confirmation of an Underlying stop', () => {
  const detail = (over: Partial<ProtectPreview>) =>
    protectDetail(
      { eligible: true, reason: null, price: 396, quantity: 5, size: 5, last: 3.5, action: 'create', distance: null, replaces: null, ...over },
      'underlying_stop',
    )

  test('names the contract, the ticker and the price', () => {
    expect(protectQuestion({ kind: 'underlying_stop', price: 396, quantity: 5 }, on(2))).toMatch(
      /^Place an underlying stop on TSLA .* 400 C at TSLA 396\.00\?$/,
    )
    expect(protectConfirm('underlying_stop')).toBe('Place underlying stop')
  })

  test('says what it does with the orders of the holding', () => {
    expect(detail({})).toBe('Creates an underlying stop at 396.00 for the whole holding')
    expect(detail({ action: 'replace', cancels: ['stop', 'take profit'] })).toBe(
      'Replaces its stop and take profit with an underlying stop at 396.00 for the whole holding',
    )
    expect(detail({ action: 'move', uncovered: 2 })).toBe('Moves the underlying stop to 396.00; 2 of 5 are not covered by it')
    expect(detail({ note: 'Only in regular hours' })).toMatch(/holding\. Only in regular hours$/)
  })
})

describe('the bar of a trail on the underlying (spec 74)', () => {
  const trail = (mode: '$' | '%', typed = '') => ({
    mode, values: { $: '', '%': '', atr: '', candles: '', [mode]: typed }, move: 'live' as const, start: 'now' as const,
  })
  const bar = (id: number, price: number, orders: OrderRow[] = [], settings = trail('$')) =>
    barAt('trail', price, { ...on(id, 398, orders), trail: settings })

  test("a call's goes under the ticker's price and a put's over it, with how far behind", () => {
    expect(bar(2, 396)).toMatchObject({ kind: 'trail', valid: true, label: 'TRAIL 396.00 · 2.00 · 5 × 400 C' })
    expect(bar(3, 400)).toMatchObject({ valid: true, label: 'TRAIL 400.00 · 2.00 · 2 × 396 P' })
    expect(bar(2, 400).reason).toBe('TSLA: underlying stop $400.00 must be below $398.00 for a call')
    expect(bar(2, 396, [], trail('%', '1')).label).toBe('TRAIL 396.00 · 1% · 5 × 400 C')
  })

  test('says what it replaces before the click, and refuses a value that cannot trail', () => {
    const pair = [order({ id: 10, order_id: 10, type: 'LMT' }), order({})]
    expect(bar(2, 396, pair).label).toBe('TRAIL 396.00 · 2.00 · 5 × 400 C · replaces stop and take profit')
    expect(bar(2, 396, [], trail('%', '200'))).toMatchObject({
      valid: false, reason: "The trail's value must be above zero and under 100",
    })
  })

  test('follows the underlying, not the premium', () => {
    expect(sourceOf(on(2))).toBe('underlying')
    expect(sourceOf(protectionOf(CALL, 'c')!)).toBe('premium')
    expect(sourceOf(protectionOf(SHARES, 's')!)).toBe('share')
  })

  test('the LIVE question says what it cancels and how it trails', () => {
    const preview = {
      eligible: true, reason: null, price: 400, quantity: 2, last: 398, action: 'replace' as const, size: 2,
      distance: 2, replaces: null, cancels: ['stop', 'take profit'], value: 2,
    }
    const how = { mode: '$' as const, move: 'live' as const, interval: '5m' as const, source: 'underlying' as const, below: false }
    expect(protectDetail(preview, 'trail', how)).toBe(
      'Replaces its stop and take profit with an underlying stop at 400.00 for the whole holding. ' +
        'Trails 2.00 behind the price. The app will then move this stop by itself, only in your favor',
    )
    expect(protectDetail({ ...preview, value: 3 }, 'trail', { ...how, mode: 'candles', move: 'close' })).toContain(
      'Trails the high of the last 3 closed 5m candles',
    )
  })
})

describe('a take profit on the underlying (spec 76)', () => {
  const PROFIT = order({ type: 'MKT', stop: null, underlying_stop: { price: null, above: false, target: 402 } })
  const forTarget = (orders: OrderRow[] = []) =>
    underlyingProtectionOf(account([SHARES, CALL, PUT], orders), 2, 'TSLA', 398, true)!

  test('the bar is over the underlying for a call and under it for a put', () => {
    expect(barAt('underlying_target', 402, forTarget())).toMatchObject({ valid: true, label: 'TP 402.00 · 5 × 400 C' })
    expect(barAt('underlying_target', 397, forTarget()).reason).toMatch(/underlying target .* must be above/)
    const put = underlyingProtectionOf(account([PUT]), 3, 'TSLA', 398, true)!
    expect(barAt('underlying_target', 394, put).valid).toBe(true)
    expect(barAt('underlying_target', 402, put).reason).toMatch(/must be below/)
  })

  test('it replaces only a take profit, and goes into the stop there is', () => {
    const limit = order({ type: 'LMT', stop: null, limit: 6 })
    expect(barAt('underlying_target', 402, forTarget([limit])).label).toBe('TP 402.00 · 5 × 400 C · replaces take profit')
    expect(barAt('underlying_target', 402, forTarget([WATCHING])).label).toBe('TP 402.00 · 5 × 400 C')
  })

  test('a stop on the premium refuses it, unless there is one on the underlying', () => {
    expect(targetRefusal(account([CALL], [order({})]), 2, 'TSLA')).toMatch(/has a stop on its premium/)
    expect(targetRefusal(account([CALL], [order({ type: 'LMT' })]), 2, 'TSLA')).toBeNull()
    expect(targetRefusal(account([CALL], [WATCHING]), 2, 'TSLA')).toBeNull()
  })

  test('a holding with only a target has no stop', () => {
    expect(stopNow(CALL, [PROFIT])).toBe('No stop')
    expect(underlyingProtectionOf(account([CALL], [PROFIT]), 2, 'TSLA', 398)!.underlying!.replaces).toEqual([])
  })

  test('its shortcut cancels it, and the confirmation says what happens', () => {
    expect(nextArmed('underlying_target', 'take_profit')).toBeNull()
    const detail = (action: ProtectPreview['action'], cancels: string[] = []) =>
      protectDetail(
        { eligible: true, reason: null, price: 402, quantity: 5, size: 5, last: 3.5, action, cancels, distance: null, replaces: null },
        'underlying_target',
      )
    expect(detail('add')).toMatch(/^Adds a take profit at 402\.00 to the underlying stop\. The order is cancelled and sent again/)
    expect(detail('move')).toBe('Moves the take profit on the underlying to 402.00')
    expect(detail('replace', ['take profit'])).toBe(
      'Replaces its take profit with a take profit on the underlying at 402.00 for the whole holding',
    )
  })
})
