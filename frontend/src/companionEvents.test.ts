import { describe, expect, it } from 'vitest'
import { fillWake, heldTickers, Proximity, rangeOf, s4Wakes, WakeQueue } from './companionEvents.ts'
import type { Signal } from './detectors.ts'
import type { AccountMessage, OrderRow, PositionRow } from './types.ts'

// 10:42:07 ET on a Friday of December
const NOW = Date.parse('2026-12-11T15:42:07Z')

const position = (more: Partial<PositionRow> = {}): PositionRow => ({
  id: 1,
  symbol: 'SPY',
  sec_type: 'STK',
  underlying: 'SPY',
  expiry: null,
  strike: null,
  right: null,
  qty: 100,
  avg_price: 600,
  cost: 60_000,
  market_value: 60_000,
  unrealized: 0,
  unrealized_pct: 0,
  realized: null,
  realized_pct: null,
  ...more,
})

const order = (more: Partial<OrderRow> = {}): OrderRow => ({
  ...position(),
  con_id: 1,
  id: 10,
  order_id: 5,
  parent_id: null,
  side: 'SELL',
  qty: 100,
  remaining: 100,
  type: 'STP',
  limit: null,
  stop: 590,
  trail_amount: null,
  trail_percent: null,
  tif: 'GTC',
  status: 'Submitted',
  modifiable: true,
  resizable: true,
  ...more,
})

const account = (positions: PositionRow[], orders: OrderRow[] = [], stale = false): AccountMessage => ({
  type: 'account',
  available: true,
  stale,
  account: 'DU1',
  mode: 'paper',
  accounts: 1,
  currency: 'USD',
  net_liquidation: null,
  cash: null,
  buying_power: null,
  daily_pnl: null,
  daily_pnl_pct: null,
  positions,
  orders,
  trades: [],
})

describe('heldTickers', () => {
  it("are the underlyings of what is held, an option's too, each once", () => {
    const held = account([
      position(),
      position({ id: 2, sec_type: 'OPT' }),
      position({ id: 3, symbol: 'QQQ', underlying: 'QQQ', qty: 0 }),
      position({ id: 4, symbol: 'ES', underlying: null }),
    ])
    expect(heldTickers(held)).toEqual(['SPY'])
    expect(heldTickers(account([position()], [], true))).toEqual([])
    expect(heldTickers(null)).toEqual([])
  })
})

describe('rangeOf', () => {
  it("is the chart's opening range if it shows one, else 15 minutes", () => {
    expect(rangeOf({ indicators: { openingRange: true }, orMinutes: 5 })).toBe(5)
    expect(rangeOf({ indicators: { openingRange: false }, orMinutes: 5 })).toBe(15)
  })
})

describe('fillWake', () => {
  const mark = {
    id: '77:1',
    con_id: 1,
    symbol: 'SPY',
    sec_type: 'STK',
    expiry: null,
    strike: null,
    right: null,
    action: 'BUY' as const,
    shares: 100,
    price: 600.1,
    time: NOW / 1000 - 3,
  }
  const executed = NOW / 1000 - 3

  it("says an execution of the account, under the underlying's ticker", () => {
    expect(fillWake(mark, executed, NOW)).toEqual({
      symbol: 'SPY',
      key: 'fill:77:1:100',
      text: 'an execution: BUY 100 SPY at 600.1',
    })
    const option = { ...mark, sec_type: 'OPT', expiry: '20261106', strike: 600, right: 'C', shares: 2 }
    expect(fillWake(option, executed, NOW)?.text).toBe('an execution: BUY 2 SPY 20261106 600 C at 600.1')
  })

  it('takes none of long ago, which the backend records late', () => {
    expect(fillWake(mark, NOW / 1000 - 3600, NOW)).toBeNull()
  })

  it('takes a later execution of an order that began long ago', () => {
    expect(fillWake({ ...mark, time: NOW / 1000 - 3600 }, executed, NOW)).not.toBeNull()
  })
})

describe('Proximity', () => {
  const target = order({ id: 11, type: 'LMT', stop: null, limit: 610 })
  const held = account([position()], [order(), target])

  it('wakes once when the price enters the last 20 % to the stop or to the target', () => {
    const proximity = new Proximity()
    expect(proximity.look(held, () => 600)).toEqual([])
    expect(proximity.look(held, () => 591.9)).toEqual([
      { symbol: 'SPY', key: 'near:1:stop:590', text: 'the price of SPY is close to its stop 590' },
    ])
    expect(proximity.look(held, () => 591)).toEqual([])
    expect(proximity.look(held, () => 608)).toEqual([
      { symbol: 'SPY', key: 'near:1:target:610', text: 'the price of SPY is close to its take profit 610' },
    ])
    // Out and back in
    expect(proximity.look(held, () => 591)).toHaveLength(1)
  })

  it('takes the 20 % of a stop past break-even from the same average', () => {
    const trailed = account([position()], [order({ type: 'TRAIL', stop: 610 })])
    expect(new Proximity().look(trailed, () => 613)).toEqual([])
    expect(new Proximity().look(trailed, () => 611.9)).toHaveLength(1)
  })

  it('is not woken by a trail that moves its own stop near the price', () => {
    const proximity = new Proximity()
    const trails = [{ con_id: 1 }]
    const at = (stop: number) => account([position()], [order({ type: 'STP', stop })])
    expect(proximity.look(at(590), () => 609, trails)).toEqual([])
    // The trail takes the stop up to under the price: its doing, not the price's
    expect(proximity.look(at(608), () => 609, trails)).toEqual([])
    expect(proximity.look(at(608), () => 609, trails)).toEqual([])
    // Away and back with the stop where it was: the price came to it
    expect(proximity.look(at(608), () => 620, trails)).toEqual([])
    expect(proximity.look(at(608), () => 609, trails)).toHaveLength(1)
  })

  it('takes a stop moved near the price with no trail for news', () => {
    const proximity = new Proximity()
    const at = (stop: number) => account([position()], [order({ type: 'STP', stop })])
    expect(proximity.look(at(590), () => 609)).toEqual([])
    expect(proximity.look(at(608), () => 609)).toHaveLength(1)
  })

  it("uses an option's own price, not its ticker's", () => {
    // Bought at 4, now at 3.2: 80 % of the way to a stop of 3
    const option = position({ sec_type: 'OPT', avg_price: 4, cost: 800, market_value: 640, qty: 2 })
    const stop = order({ sec_type: 'OPT', stop: 3 })
    expect(new Proximity().look(account([option], [stop]), () => 600)).toHaveLength(1)
  })

  it('takes no leg of an entry still to fill', () => {
    const entry = order({ id: 12, order_id: 9, side: 'BUY', type: 'LMT', stop: null, limit: 580 })
    const leg = order({ id: 13, order_id: 10, parent_id: 9, stop: 590 })
    expect(new Proximity().look(account([position()], [entry, leg]), () => 591)).toEqual([])
  })

  it('takes no order that adds to the holding', () => {
    const adding = order({ side: 'BUY', type: 'LMT', stop: null, limit: 590 })
    expect(new Proximity().look(account([position()], [adding]), () => 590)).toEqual([])
  })
})

describe('s4Wakes', () => {
  // 15:30 ET of that Friday
  const S4 = Date.parse('2026-12-11T20:30:00Z')
  const option = position({ id: 2, symbol: 'QQQ', underlying: 'QQQ', sec_type: 'OPT' })

  it('wakes with options still open at 15:30 ET, and shares at 15:55', () => {
    const held = account([position(), option])
    expect(s4Wakes(held, S4 - 1000)).toEqual([])
    expect(s4Wakes(held, S4)).toEqual([
      { symbol: 'QQQ', key: 's4:2026-12-11:options', text: 'it is 15:30 ET (S4) and options are still open', once: true },
    ])
    expect(s4Wakes(held, S4 + 25 * 60_000).map((one) => one.key)).toEqual([
      's4:2026-12-11:shares',
      's4:2026-12-11:options',
    ])
  })

  it('wakes with nothing held, or with an account that is old', () => {
    expect(s4Wakes(account([]), S4)).toEqual([])
    expect(s4Wakes(account([option], [], true), S4)).toEqual([])
  })
})

describe('WakeQueue', () => {
  const cross = { symbol: 'SPY', key: 'cross:above:vwap', text: 'SPY crossed above VWAP' }

  it('gives what happened to a ticker, with how long ago', () => {
    const queue = new WakeQueue()
    queue.add(cross, NOW)
    expect(queue.next([], NOW + 5000)).toEqual({
      symbol: 'SPY',
      wakes: [{ key: cross.key, text: cross.text, age: 5 }],
    })
    expect(queue.next([], NOW + 6000)).toBeNull()
  })

  it('takes only once what happens once, however often it is told', () => {
    const queue = new WakeQueue()
    const hour = { symbol: 'SPY', key: 's4:2026-12-11:shares', text: 'S4', once: true }
    queue.add(hour, NOW)
    expect(queue.next([], NOW)?.wakes).toHaveLength(1)
    queue.add(hour, NOW + 5000)
    expect(queue.next([], NOW + 5000)).toBeNull()
  })

  it('keeps the setup of a wake while the backend says to wait', () => {
    const queue = new WakeQueue()
    const setup = { rule: 'E2' } as Signal
    queue.add({ symbol: 'SPY', key: 'setup:E2', text: 'E2', setup, once: true }, NOW)
    queue.answered(queue.next([], NOW)!, { retry_in: 30, paused: null }, NOW)
    expect(queue.next([], NOW + 30_000)?.wakes).toEqual([{ key: 'setup:E2', text: 'E2', age: 30, setup }])
  })

  it('looks over each held ticker, after what happened', () => {
    const queue = new WakeQueue()
    queue.add(cross, NOW)
    expect(queue.next(['QQQ'], NOW)?.symbol).toBe('SPY')
    expect(queue.next(['QQQ'], NOW)).toEqual({
      symbol: 'QQQ',
      wakes: [{ key: 'review', text: 'periodic review of the open holding', age: 0 }],
    })
  })

  it('joins what arrives while the backend says to wait', () => {
    const queue = new WakeQueue()
    queue.add(cross, NOW)
    const asked = queue.next([], NOW)!
    queue.answered(asked, { retry_in: 120, paused: null }, NOW)
    queue.add({ ...cross, key: 'rvol', text: 'SPY RVOL 2.1×' }, NOW + 1000)
    expect(queue.next([], NOW + 30_000)).toBeNull()
    // Asked again within the minute: the limits may have changed
    expect(queue.next([], NOW + 60_000)?.wakes.map((wake) => wake.key)).toEqual(['cross:above:vwap', 'rvol'])
  })

  it("doesn't hold an event back for a review that waits", () => {
    const queue = new WakeQueue()
    queue.answered(queue.next(['SPY'], NOW)!, { retry_in: 600, paused: null }, NOW)
    expect(queue.next(['SPY'], NOW + 1000)).toBeNull()
    queue.add(cross, NOW + 2000)
    expect(queue.next(['SPY'], NOW + 3000)?.wakes.map((wake) => wake.key)).toEqual([cross.key, 'review'])
  })

  it('drops what happened under a limit, and asks again later', () => {
    const queue = new WakeQueue()
    queue.add(cross, NOW)
    queue.answered(queue.next([], NOW)!, { retry_in: 60, paused: 'Daily limit' }, NOW)
    expect(queue.next([], NOW + 61_000)).toBeNull()
  })

  it('keeps what waits for the backend, however long', () => {
    const queue = new WakeQueue()
    queue.add(cross, NOW)
    for (let minute = 0; minute < 30; minute++) {
      queue.answered(queue.next([], NOW + minute * 60_000)!, { retry_in: 1800, paused: null }, NOW + minute * 60_000)
    }
    expect(queue.next([], NOW + 30 * 60_000)?.wakes).toEqual([{ key: cross.key, text: cross.text, age: 1800 }])
  })

  it('forgets what is a quarter of an hour old', () => {
    const queue = new WakeQueue()
    queue.add(cross, NOW)
    expect(queue.next([], NOW + 16 * 60_000)).toBeNull()
  })

  const hour = { symbol: 'SPY', key: 's4:2026-12-11:shares', text: 'S4', once: true }
  const setup = { symbol: 'SPY', key: 'setup:E2', text: 'E2', setup: { rule: 'E2' } as Signal, once: true }
  const keys = (asked: ReturnType<WakeQueue['next']>) => asked?.wakes.map((wake) => wake.key)

  it('asks again of what happens once after a failed call, three times at most', () => {
    const queue = new WakeQueue()
    queue.add(cross, NOW)
    queue.add(hour, NOW)
    queue.failed(queue.next([], NOW)!, NOW)
    expect(queue.next([], NOW + 30_000)).toBeNull()
    expect(keys(queue.next([], NOW + 60_000))).toEqual([hour.key])
    queue.add(hour, NOW + 60_000)
    expect(queue.next([], NOW + 60_000)).toBeNull()

    const again = new WakeQueue()
    again.add(hour, NOW)
    for (let minute = 0; minute < 3; minute++) {
      again.failed(again.next([], NOW + minute * 60_000)!, NOW + minute * 60_000)
    }
    again.add(hour, NOW + 3 * 60_000)
    expect(again.next([], NOW + 3 * 60_000)).toBeNull()
  })

  it("doesn't count as a try what had no price to be asked with", () => {
    const queue = new WakeQueue()
    queue.add(cross, NOW)
    queue.add(hour, NOW)
    for (let minute = 0; minute < 5; minute++) {
      queue.deferred(queue.next([], NOW + minute * 60_000)!, NOW + minute * 60_000)
    }
    expect(queue.next([], NOW + 5 * 60_000)).toEqual({ symbol: 'SPY', wakes: [{ key: hour.key, text: 'S4', age: 300 }] })
  })

  it('keeps what happens once under a limit, to ask when it lifts', () => {
    const queue = new WakeQueue()
    queue.add(cross, NOW)
    queue.add(hour, NOW)
    queue.answered(queue.next([], NOW)!, { retry_in: 60, paused: 'Daily limit' }, NOW)
    expect(keys(queue.next([], NOW + 60_000))).toEqual([hour.key])
  })

  it('never loses S4 or an invalidation by age within the day', () => {
    const queue = new WakeQueue()
    queue.add(hour, NOW)
    queue.failed(queue.next([], NOW)!, NOW)
    expect(keys(queue.next([], NOW + 40 * 60_000))).toEqual([hour.key])
    queue.failed({ symbol: 'SPY', wakes: [{ key: hour.key, text: 'S4', age: 2400 }] }, NOW + 40 * 60_000)
    expect(queue.next([], NOW + 24 * 3600_000)).toBeNull()
  })

  it('lets a setup not yet judged expire a quarter of an hour after it was seen', () => {
    for (const retried of ['failed', 'paused'] as const) {
      const queue = new WakeQueue()
      queue.add(setup, NOW)
      const asked = queue.next([], NOW)!
      if (retried === 'failed') queue.failed(asked, NOW)
      else queue.answered(asked, { retry_in: 60, paused: 'Daily limit' }, NOW)
      expect(queue.next([], NOW + 16 * 60_000)).toBeNull()
    }
  })

  it('waits a minute before another try of a failed one', () => {
    const queue = new WakeQueue()
    queue.failed(queue.next(['SPY'], NOW)!, NOW)
    expect(queue.next(['SPY'], NOW + 30_000)).toBeNull()
    expect(queue.next(['SPY'], NOW + 60_000)).not.toBeNull()
  })
})
