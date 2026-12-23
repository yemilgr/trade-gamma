import { describe, expect, it } from 'vitest'
import { cardStates, invalidationWakes, outcomeLine, panelCards, type StateFacts } from './cardStates.ts'
import { cardsOf, replyCard, type Recorded, type RecommendationCard } from './companion.ts'
import { WakeQueue } from './companionEvents.ts'
import type { FillMark } from './fillMarks.ts'
import type { AccountMessage, Candle, OrderRow, PositionRow } from './types.ts'

const at = (time: string) => Date.parse(`2026-12-16T${time}:00-05:00`) / 1000

// An ATR of 10: M is 0.30
const ATR = 10

const rec = (over: Partial<Recorded> = {}): Recorded => ({
  action: 'Open Long',
  entry: 600,
  stop: 598,
  target: 604,
  invalidation: null,
  rule: 'E1',
  confidence: 'medium',
  why: 'w',
  ...over,
})

let ids = 0
const card = (time: string, over: Partial<Recorded> = {}, symbol = 'QQQ'): RecommendationCard =>
  cardsOf(symbol, 600, at(time) * 1000, [{ id: ++ids, ...rec(over) }])[0]

const candle = (time: string, low: number, high: number, close = (low + high) / 2): Candle => ({
  time: at(time),
  open: close,
  high,
  low,
  close,
  volume: 100,
})

const mark = (time: string, over: Partial<FillMark> = {}): FillMark => ({
  id: `${++ids}`,
  con_id: 1,
  symbol: 'QQQ',
  sec_type: 'STK',
  expiry: null,
  strike: null,
  right: null,
  action: 'BUY',
  shares: 100,
  price: 600,
  time: at(time),
  ...over,
})

const holding = (qty: number, over: Partial<PositionRow> = {}): PositionRow => ({
  id: 1,
  symbol: 'QQQ',
  sec_type: 'STK',
  underlying: 'QQQ',
  expiry: null,
  strike: null,
  right: null,
  qty,
  avg_price: 599,
  cost: 599 * qty,
  market_value: 600 * qty,
  unrealized: 0,
  unrealized_pct: 0,
  realized: 0,
  realized_pct: 0,
  ...over,
})

const stopOrder = (stop: number, over: Partial<OrderRow> = {}): OrderRow => ({
  con_id: 1,
  symbol: 'QQQ',
  sec_type: 'STK',
  underlying: 'QQQ',
  expiry: null,
  strike: null,
  right: null,
  id: 9,
  order_id: 9,
  parent_id: null,
  side: 'SELL',
  qty: 100,
  type: 'STP',
  limit: null,
  stop,
  trail_amount: null,
  trail_percent: null,
  tif: 'GTC',
  status: 'Submitted',
  modifiable: true,
  resizable: true,
  ...over,
})

const account = (positions: PositionRow[] = [], orders: OrderRow[] = []): AccountMessage =>
  ({ type: 'account', available: true, stale: false, positions, orders, trades: [] }) as unknown as AccountMessage

const facts = (now: string, over: Partial<StateFacts> = {}): StateFacts => ({
  now: at(now) * 1000,
  fills: [],
  account: account(),
  candlesOf: () => null,
  atr: () => ATR,
  price: () => 600,
  invalidated: new Map(),
  ...over,
})

const candles = (...list: Candle[]) => () => ({ candles: list, interval: '1m' as const })

const stateOf = (one: RecommendationCard, given: StateFacts, others: RecommendationCard[] = []) =>
  cardStates([...others, one], given).get(one.id)

describe('an entry', () => {
  it('is active within M of the entry', () => {
    const one = card('10:00')
    const given = facts('10:05', { price: () => 600.3, candlesOf: candles(candle('10:01', 599.8, 600.3)) })
    expect(stateOf(one, given)).toBe('active')
  })

  it('expires once the price goes more than M away, and stays so when it comes back', () => {
    const one = card('10:00')
    expect(stateOf(one, facts('10:05', { price: () => 600.31 }))).toBe('expired')
    const back = facts('10:05', { candlesOf: candles(candle('10:01', 599.69, 600), candle('10:02', 600, 600)) })
    expect(stateOf(one, back)).toBe('expired')
  })

  it('does not take the price before the card was made for it', () => {
    const one = card('10:02')
    const given = facts('10:05', { candlesOf: candles(candle('10:01', 590, 610, 600), candle('10:02', 600, 600)) })
    expect(stateOf(one, given)).toBe('active')
  })

  it('expires at 15:30', () => {
    const one = card('15:00')
    expect(stateOf(one, facts('15:29'))).toBe('active')
    expect(stateOf(one, facts('15:30'))).toBe('expired')
  })

  it('is taken by shares or a call bought for a long, shares short or a put bought for a short', () => {
    const long = card('10:00')
    const short = card('10:00', { action: 'Open Short', stop: 602, target: 596 })
    const taken = (one: RecommendationCard, fill: FillMark, held: PositionRow[]) =>
      stateOf(one, facts('10:05', { fills: [fill], account: account(held) }))
    const call = { sec_type: 'OPT', expiry: '20261216', strike: 600, right: 'C' }
    const put = { ...call, right: 'P' }
    expect(taken(long, mark('10:01'), [holding(100)])).toBe('taken')
    expect(taken(long, mark('10:01', call), [holding(1, call)])).toBe('taken')
    expect(taken(long, mark('10:01', put), [holding(1, put)])).toBe('active')
    expect(taken(short, mark('10:01', { action: 'SELL' }), [holding(-100)])).toBe('taken')
    expect(taken(short, mark('10:01', put), [holding(1, put)])).toBe('taken')
    expect(taken(short, mark('10:01', call), [holding(1, call)])).toBe('active')
  })

  it('is not taken by a sale that closes a long, nor a buy that covers a short', () => {
    const short = card('10:00', { action: 'Open Short', stop: 602, target: 596 })
    const long = card('10:00')
    expect(stateOf(short, facts('10:05', { fills: [mark('10:01', { action: 'SELL' })] }))).toBe('active')
    expect(stateOf(long, facts('10:05', { fills: [mark('10:01')] }))).toBe('active')
  })

  it('goes by what the order opened while the account is not known', () => {
    const one = card('10:00')
    const given = facts('10:05', { account: null, fills: [mark('10:01', { opens: true })] })
    expect(stateOf(one, given)).toBe('taken')
  })

  it('is not taken by an execution before it, nor after it was no longer active', () => {
    const one = card('10:00')
    const held = account([holding(100)])
    expect(stateOf(one, facts('10:05', { account: held, fills: [mark('09:59')] }))).toBe('active')
    const gone = facts('10:05', {
      account: held,
      candlesOf: candles(candle('10:01', 600, 601)),
      fills: [mark('10:03')],
    })
    expect(stateOf(one, gone)).toBe('expired')
    // Filled within the candle that then ran away
    expect(stateOf(one, { ...gone, fills: [mark('10:01')] })).toBe('taken')
  })

  it('is invalidated when its invalidation held', () => {
    const one = card('10:00')
    const given = facts('10:05', { invalidated: new Map([[one.id, at('10:03')]]) })
    expect(stateOf(one, given)).toBe('invalidated')
  })

  it('is superseded by a newer recommendation of the ticker, not by one of another nor by a repeat', () => {
    const one = card('10:00')
    expect(stateOf(one, facts('10:05'), [card('10:02', { action: 'Wait' })])).toBe('superseded')
    expect(stateOf(one, facts('10:05'), [card('10:02', {}, 'SPY')])).toBe('active')
    const repeated = { ...one, times: 2, lastTime: at('10:04') * 1000 }
    expect(stateOf(repeated, facts('10:05'), [card('10:02', { action: 'Wait' })])).toBe('active')
  })

  it('judges a ticker on no chart by the hour, the executions and the later cards alone', () => {
    const one = card('10:00')
    expect(stateOf(one, facts('10:05', { price: () => null, atr: () => null }))).toBe('active')
  })
})

describe('a management card', () => {
  const close = () => card('10:00', { action: 'Close', holding: 'QQQ shares' })
  const partial = () => card('10:00', { action: 'Take partial', holding: 'QQQ shares' })
  const move = (stop: number | null = 599.5) => card('10:00', { action: 'Move stop', stop, holding: 'QQQ shares' })
  const sale = (time: string, shares = 100) => mark(time, { action: 'SELL', shares })

  it('is active while its holding is open and nothing was done', () => {
    expect(stateOf(close(), facts('10:05', { account: account([holding(100)]) }))).toBe('active')
    expect(stateOf(close(), facts('10:05', { account: null }))).toBe('active')
  })

  it('Close is followed by a sale that closes the holding, not by one that reduces it', () => {
    expect(stateOf(close(), facts('10:05', { fills: [sale('10:01')] }))).toBe('followed')
    const half = facts('10:05', { account: account([holding(50)]), fills: [sale('10:01', 50)] })
    expect(stateOf(close(), half)).toBe('active')
    expect(stateOf(partial(), half)).toBe('followed')
  })

  it('Close of a short is followed by the buy that covers it', () => {
    // Flat after buying 100: it was short 100
    expect(stateOf(close(), facts('10:05', { fills: [mark('10:01')] }))).toBe('followed')
    const added = facts('10:05', { account: account([holding(200)]), fills: [mark('10:01')] })
    expect(stateOf(close(), added)).toBe('active')
  })

  it('Move stop is followed by a stop of the holding within M of the one proposed', () => {
    const moved = (stop: number) => facts('10:05', { account: account([holding(100)], [stopOrder(stop)]) })
    expect(stateOf(move(), moved(599.8))).toBe('followed')
    expect(stateOf(move(), moved(599.9))).toBe('active')
    // A break-even stop is recorded with no price: it is the average
    expect(stateOf(move(null), moved(599))).toBe('followed')
  })

  it('Move stop is not followed by a trail’s move, only by where the user put its stop', () => {
    const trailed = (userStop: number, orderStop: number) =>
      facts('10:05', {
        account: account([holding(100)], [stopOrder(orderStop)]),
        trails: [{ con_id: 1, user_stop: userStop }],
      })
    // The trail took the stop where the card proposed it
    expect(stateOf(move(), trailed(590, 599.5))).toBe('active')
    // The user dragged it there, wherever the trail has it since
    expect(stateOf(move(), trailed(599.5, 601))).toBe('followed')
  })

  it('Move stop of an option goes by the underlying stop', () => {
    const call = { sec_type: 'OPT', expiry: '20261216', strike: 600, right: 'C' }
    const one = card('10:00', { action: 'Move stop', stop: 599.5, holding: 'QQQ 2026-12-16 600 C' })
    const order = stopOrder(0, { type: 'MKT', stop: null, underlying_stop: { price: 599.6, above: false } })
    expect(stateOf(one, facts('10:05', { account: account([holding(1, call)], [order]) }))).toBe('followed')
  })

  it('is superseded by a newer card of the same holding, not by an entry or another holding’s', () => {
    const given = facts('10:05', { account: account([holding(100)]) })
    expect(stateOf(close(), given, [card('10:02', { action: 'Take partial', holding: 'QQQ shares' })])).toBe('superseded')
    expect(stateOf(close(), given, [card('10:02', { action: 'Close', holding: 'QQQ 2026-12-16 600 C' })])).toBe('active')
    expect(stateOf(close(), given, [card('10:02')])).toBe('active')
  })

  it('no longer applies once the holding was closed another way', () => {
    expect(stateOf(partial(), facts('10:05'))).toBe('no longer applies')
    // A Move stop, with the holding sold
    expect(stateOf(move(), facts('10:05', { fills: [sale('10:01')] }))).toBe('no longer applies')
  })
})

describe('Wait and replies', () => {
  it('have no state', () => {
    const wait = card('10:00', { action: 'Wait' })
    const reply = replyCard('QQQ', 600, at('10:00') * 1000, 'Why?', 'Because', { question: true })
    expect(cardStates([wait, reply], facts('10:05')).size).toBe(0)
  })
})

describe('panelCards', () => {
  it('has the active ones, the last seen first, and the rest apart', () => {
    const old = card('09:40')
    const first = { ...card('09:50', {}, 'SPY'), times: 2, lastTime: at('10:04') * 1000 }
    const second = card('10:00', {}, 'IWM')
    const reply = replyCard('QQQ', 600, at('09:45') * 1000, 'Why?', 'Because', { question: true })
    const cards = [second, first, reply, old]
    const states = new Map([
      [old.id, 'expired' as const],
      [first.id, 'active' as const],
      [second.id, 'active' as const],
    ])
    expect(panelCards(cards, states)).toEqual({ now: [first, second], earlier: [reply, old] })
  })

  it('takes a card whose state is not worked out yet as active', () => {
    const one = card('10:00')
    expect(panelCards([one], new Map())).toEqual({ now: [one], earlier: [] })
  })
})

describe('outcomeLine', () => {
  it('says what the price touched first', () => {
    const one = card('10:00')
    expect(outcomeLine({ ...one, firstTouch: 'target' })).toBe('Outcome: target first')
    expect(outcomeLine({ ...one, firstTouch: 'neither' })).toBe('Outcome: neither target nor stop')
    expect(outcomeLine(one)).toBeNull()
  })
})

describe('an invalidation that wakes the companion', () => {
  const invalidation = { level: 599, side: 'below' as const, label: '5m close below 599' }
  const taken = card('10:00', { invalidation })
  // Taken at 10:01 and invalidated at 10:15, seen at 10:16
  const given = (over: Partial<StateFacts> = {}) =>
    facts('10:16', {
      account: account([holding(100)]),
      fills: [mark('10:01')],
      candlesOf: candles(candle('10:14', 598, 599), candle('10:15', 598, 599)),
      invalidated: new Map([[taken.id, at('10:15')]]),
      ...over,
    })
  const wakes = (one = given(), since = at('09:30')) => invalidationWakes([taken], one, since)

  it('says which card, what holding and what was invalidated, the same for every page', () => {
    expect(wakes()).toEqual([
      {
        symbol: 'QQQ',
        key: `invalidated:${taken.id}`,
        text: 'S3: the Open Long (E1) of 10:00 ET, which QQQ shares took, was invalidated at 10:15 ET: 5m close below 599',
        once: true,
      },
    ])
  })

  it('wakes once, however often it is looked at', () => {
    const queue = new WakeQueue()
    const now = at('10:16') * 1000
    for (const one of wakes()) queue.add(one, now)
    expect(queue.next([], now)?.wakes).toHaveLength(1)
    for (const one of wakes()) queue.add(one, now + 1000)
    expect(queue.next([], now + 1000)).toBeNull()
  })

  it('does not wake with the holding closed, even if the contract is held again', () => {
    const sold = mark('10:05', { action: 'SELL' })
    expect(wakes(given({ account: account(), fills: [mark('10:01'), sold] }))).toEqual([])
    expect(wakes(given({ fills: [mark('10:01'), sold, mark('10:10')] }))).toEqual([])
  })

  it('wakes while part of the holding is left', () => {
    const half = mark('10:05', { action: 'SELL', shares: 50 })
    expect(wakes(given({ account: account([holding(50)]), fills: [mark('10:01'), half] }))).toHaveLength(1)
  })

  it('does not wake for a card not taken', () => {
    expect(wakes(given({ fills: [] }))).toEqual([])
    // Taken only after it was invalidated
    expect(wakes(given({ fills: [mark('10:15', { time: at('10:15') + 30 })] }))).toEqual([])
  })

  it('does not wake with no invalidation, or one from before the companion was switched on', () => {
    expect(wakes(given({ invalidated: new Map() }))).toEqual([])
    expect(wakes(given(), at('10:15') + 1)).toEqual([])
  })

  it('waits for the candle after, so that the one that closed across is final', () => {
    expect(wakes(given({ candlesOf: candles(candle('10:14', 598, 599)) }))).toEqual([])
  })

  it('does not take a stale account for an open holding', () => {
    expect(wakes(given({ account: { ...account([holding(100)]), stale: true } as AccountMessage }))).toEqual([])
  })
})
