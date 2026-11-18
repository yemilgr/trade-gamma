import { describe, expect, test } from 'vitest'
import {
  CandleListeners,
  keepTickers,
  ofSessionKey,
  only,
  receive,
  sessionKey,
  withLiveProfile,
} from './tickerData.ts'
import type { BookSample, Profile } from './types.ts'

// A profile of symbol taken at ts, nothing else of it mattering here
function profileOf(symbol: string, ts: string): Profile {
  return {
    symbol,
    snapshot_id: 1,
    ts,
    session_date: '2026-10-30',
    data_mode: 'live',
    spot: 762,
    discarded: 0,
    expirations: [],
    strikes: [],
    metrics: {
      VOL: { bars: [], majors: [], zero_gamma: null },
      OI: { bars: [], majors: [], zero_gamma: null },
    },
  }
}

describe('receive', () => {
  test("makes a cycle's profile its ticker's live one, and counts the cycle", () => {
    const profile = profileOf('SPY', '2026-10-30T14:00:00Z')
    let data = keepTickers({}, ['SPY', 'QQQ'])
    data = receive(data, { type: 'profile', profile })
    data = receive(data, { type: 'profile', profile: profileOf('SPY', '2026-10-30T14:01:00Z') })
    expect(data.SPY.profile?.ts).toBe('2026-10-30T14:01:00Z')
    expect(data.SPY.cycles).toBe(2)
    expect(data.QQQ.profile).toBeNull()
    expect(data.QQQ.cycles).toBe(0)
  })

  test("ignores a profile of a ticker no chart has", () => {
    const data = keepTickers({}, ['SPY'])
    expect(receive(data, { type: 'profile', profile: profileOf('QQQ', '2026-10-30T14:00:00Z') })).toBe(data)
  })

  test('gives a spot to its ticker alone', () => {
    const data = keepTickers({}, ['SPY', 'QQQ'])
    const after = receive(data, { type: 'spot', symbol: 'SPY', price: 762.1, ts: '2026-10-30T14:00:00Z' })
    expect(after.SPY.spot).toBe(762.1)
    expect(after.QQQ.spot).toBeNull()
  })

  test('ignores a ticker no chart has: one let go of, its last messages still arriving', () => {
    const data = keepTickers({}, ['SPY'])
    const after = receive(data, { type: 'spot', symbol: 'QQQ', price: 640, ts: '2026-10-30T14:00:00Z' })
    expect(after).toBe(data)
  })

  test('adds each batch of trades to those heard of its ticker', () => {
    const first = { time: 100, side: 'buy', venue: 'exchange', price: 762, volume: 500, prints: 3 } as const
    const second = { time: 101, side: 'sell', venue: 'exchange', price: 761.9, volume: 900, prints: 4 } as const
    let data = keepTickers({}, ['SPY', 'QQQ'])
    data = receive(data, { type: 'trades', symbol: 'SPY', groups: [first] })
    data = receive(data, { type: 'trades', symbol: 'SPY', groups: [second] })
    expect(data.SPY.groups).toEqual([first, second])
    expect(data.QQQ.groups).toEqual([])
  })

  test('adds each sample of the book to those heard of its ticker', () => {
    const first = { time: 100, bids: [[762, 300]], asks: [[762.01, 200]] } satisfies BookSample
    const second = { time: 102, bids: [[762.01, 100]], asks: [[762.02, 400]] } satisfies BookSample
    let data = keepTickers({}, ['SPY', 'QQQ'])
    data = receive(data, { type: 'book', symbol: 'SPY', sample: first })
    data = receive(data, { type: 'book', symbol: 'SPY', sample: second })
    expect(data.SPY.samples).toEqual([first, second])
    expect(data.QQQ.samples).toEqual([])
  })

  test('keeps what the backend last said of the liquidity of its ticker', () => {
    const said = { type: 'liquidity', symbol: 'SPY', book: 'limit', trades: 'ok' } as const
    const data = receive(keepTickers({}, ['SPY', 'QQQ']), said)
    expect(data.SPY.liquidity).toEqual(said)
    expect(data.QQQ.liquidity).toBeNull()
  })
})

describe('keepTickers', () => {
  test('keeps what was heard of a ticker still on a chart', () => {
    const data = receive(keepTickers({}, ['SPY']), {
      type: 'spot',
      symbol: 'SPY',
      price: 762.1,
      ts: '2026-10-30T14:00:00Z',
    })
    expect(keepTickers(data, ['SPY', 'QQQ']).SPY.spot).toBe(762.1)
  })

  test('lets go of a ticker no chart has: back later, it starts from nothing', () => {
    const data = receive(keepTickers({}, ['SPY']), {
      type: 'spot',
      symbol: 'SPY',
      price: 762.1,
      ts: '2026-10-30T14:00:00Z',
    })
    const without = keepTickers(data, ['QQQ'])
    expect(Object.keys(without)).toEqual(['QQQ'])
    expect(keepTickers(without, ['QQQ', 'SPY']).SPY.spot).toBeNull()
  })

  test('is the same data when the tickers are the same, so nothing renders again', () => {
    const data = keepTickers({}, ['SPY', 'QQQ'])
    expect(keepTickers(data, ['QQQ', 'SPY'])).toBe(data)
  })
})

describe('withLiveProfile', () => {
  test("makes /api/profile's answer its ticker's live profile, no cycle counted", () => {
    const answer = profileOf('SPY', '2026-10-30T14:00:00Z')
    const data = withLiveProfile(keepTickers({}, ['SPY']), answer)
    expect(data.SPY.profile).toBe(answer)
    expect(data.SPY.cycles).toBe(0)
  })

  test("doesn't replace a newer profile, a cycle's heard while the answer came", () => {
    const cycle = profileOf('SPY', '2026-10-30T14:01:00Z')
    const data = receive(keepTickers({}, ['SPY']), { type: 'profile', profile: cycle })
    expect(withLiveProfile(data, profileOf('SPY', '2026-10-30T14:00:00Z')).SPY.profile).toBe(cycle)
  })

  test('ignores a profile of a ticker no chart has', () => {
    const data = keepTickers({}, ['SPY'])
    expect(withLiveProfile(data, profileOf('QQQ', '2026-10-30T14:00:00Z'))).toBe(data)
  })
})

describe('CandleListeners', () => {
  const bar = { time: 1000, open: 762, high: 763, low: 761, close: 762.5, volume: 1200 }

  test('hands a candle to each chart of its ticker and interval alone', () => {
    const listeners = new CandleListeners()
    const heard: string[] = []
    listeners.listen('SPY', '5m', () => heard.push('SPY 5m, 1st'))
    listeners.listen('SPY', '5m', () => heard.push('SPY 5m, 2nd'))
    listeners.listen('SPY', '1m', () => heard.push('SPY 1m'))
    listeners.listen('QQQ', '5m', () => heard.push('QQQ 5m'))
    listeners.send({ type: 'candle', symbol: 'SPY', interval: '5m', bar })
    expect(heard).toEqual(['SPY 5m, 1st', 'SPY 5m, 2nd'])
  })

  test('hands nothing more to a chart that stopped listening', () => {
    const listeners = new CandleListeners()
    const heard: number[] = []
    const stop = listeners.listen('SPY', '5m', (candle) => heard.push(candle.time))
    listeners.send({ type: 'candle', symbol: 'SPY', interval: '5m', bar })
    stop()
    listeners.send({ type: 'candle', symbol: 'SPY', interval: '5m', bar: { ...bar, time: 1300 } })
    expect(heard).toEqual([1000])
  })
})

describe('CandleListeners, a contract\'s price', () => {
  const message = { type: 'contract_spot' as const, con_id: 7, price: 4.5, greeks: null, ts: '2026-11-09T15:00:00Z' }

  test('hands the price to each chart of its contract alone, with its time in Unix seconds', () => {
    const listeners = new CandleListeners()
    const heard: string[] = []
    listeners.listenContract(7, (price, ts) => heard.push(`7: ${price} ${ts}`))
    listeners.listenContract(8, () => heard.push('8'))
    listeners.sendContract(message)
    expect(heard).toEqual([`7: 4.5 ${Date.parse(message.ts) / 1000}`])
  })

  test('hands nothing more to a chart that stopped listening', () => {
    const listeners = new CandleListeners()
    const heard: number[] = []
    const stop = listeners.listenContract(7, (price) => heard.push(price))
    stop()
    listeners.sendContract(message)
    expect(heard).toEqual([])
  })
})

describe('only', () => {
  test("lets go of what's of a key no longer wanted", () => {
    expect(only({ SPY: 1, QQQ: 2 }, ['QQQ', 'IWM'])).toEqual({ QQQ: 2 })
  })

  test('is the same record with nothing to let go of', () => {
    const record = { SPY: 1 }
    expect(only(record, ['SPY', 'QQQ'])).toBe(record)
  })
})

describe('sessionKey', () => {
  test("tells a ticker's sessions apart, today's too, and gives them back", () => {
    expect(sessionKey('SPY', null)).not.toBe(sessionKey('SPY', '2026-10-29'))
    expect(ofSessionKey(sessionKey('SPY', '2026-10-29'))).toEqual({ symbol: 'SPY', session: '2026-10-29' })
    expect(ofSessionKey(sessionKey('SPY', null))).toEqual({ symbol: 'SPY', session: null })
  })
})

describe('CandleListeners, a contract\'s greeks', () => {
  const greeks = { delta: 0.45, gamma: 0.01, theta: -0.08, vega: 0.14, iv: 0.2 }
  const message = { type: 'contract_spot' as const, con_id: 7, price: 4.5, greeks, ts: '2026-11-09T15:00:00Z' }

  test('hands the greeks to the charts of its contract alone', () => {
    const listeners = new CandleListeners()
    const heard: string[] = []
    listeners.listenContractGreeks(7, (g) => heard.push(`7: ${g.delta}`))
    listeners.listenContractGreeks(8, () => heard.push('8'))
    listeners.sendContract(message)
    expect(heard).toEqual(['7: 0.45'])
  })

  test('hands nothing when the message has none, or to one that stopped', () => {
    const listeners = new CandleListeners()
    const heard: number[] = []
    const stop = listeners.listenContractGreeks(7, (g) => heard.push(g.delta ?? 0))
    listeners.sendContract({ ...message, greeks: null })
    stop()
    listeners.sendContract(message)
    expect(heard).toEqual([])
  })
})

describe('the live internals', () => {
  test('go to each listener until it stops hearing', () => {
    const listeners = new CandleListeners()
    const heard: number[] = []
    const stop = listeners.listenInternal((message) => heard.push('value' in message ? message.value : -1))

    listeners.sendInternal({ type: 'internal', id: 'tick', value: 412, time: 1 })
    stop()
    listeners.sendInternal({ type: 'internal', id: 'tick', value: -3, time: 2 })

    expect(heard).toEqual([412])
  })
})
