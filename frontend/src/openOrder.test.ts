import { describe, expect, test } from 'vitest'
import {
  canConfirm,
  describeContract,
  describeCost,
  openTitle,
  requestOf,
  opensFromKey,
  parseQuantity,
  initialPick,
  movePick,
  chainKey,
  pickedContract,
  formatQuote,
  expirationLabel,
  type Chain,
  type ChainContract,
  type OpenPreview,
} from './openOrder.ts'

const PREVIEW: OpenPreview = {
  symbol: 'SPY',
  side: 'long',
  mode: 'paper',
  order_type: 'LMT',
  entry: 100,
  quantity: 2,
  cost: 200,
  stop_loss: 99,
  take_profit: 102,
}

describe('opensFromKey', () => {
  const free = { inTextField: false, hasSelection: false, dialogOpen: false }

  test('opens with the focus out of a text field, no selection and no dialog', () => {
    expect(opensFromKey(free)).toBe(true)
  })

  test('not in a text field, over a selection or with a dialog open', () => {
    expect(opensFromKey({ ...free, inTextField: true })).toBe(false)
    expect(opensFromKey({ ...free, hasSelection: true })).toBe(false)
    expect(opensFromKey({ ...free, dialogOpen: true })).toBe(false)
  })
})

describe('parseQuantity', () => {
  test("blank is the Budget's", () => {
    expect(parseQuantity('')).toEqual({ type: 'blank' })
    expect(parseQuantity('  ')).toEqual({ type: 'blank' })
  })

  test('whole positive numbers', () => {
    expect(parseQuantity('15')).toEqual({ type: 'quantity', value: 15 })
    expect(parseQuantity(' 007 ')).toEqual({ type: 'quantity', value: 7 })
  })

  test('anything else is invalid', () => {
    for (const text of ['0', '-2', '1.5', '1e3', 'abc', '10 shares']) {
      expect(parseQuantity(text)).toEqual({ type: 'invalid' })
    }
  })
})

test('openTitle names the side and the ticker', () => {
  expect(openTitle('long', 'SPY')).toBe('Open Long SPY')
  expect(openTitle('short', 'QQQ')).toBe('Open Short QQQ')
  expect(openTitle('call', 'SPX')).toBe('Buy Call SPX')
  expect(openTitle('put', 'SPY')).toBe('Buy Put SPY')
})

test('requestOf asks shares by side and an option, always long, by its right', () => {
  expect(requestOf('short', 'SPY', 3)).toEqual({ symbol: 'SPY', side: 'short', quantity: 3 })
  expect(requestOf('call', 'SPY', null)).toEqual({
    symbol: 'SPY',
    side: 'long',
    quantity: null,
    option: 'call',
  })
  expect(requestOf('put', 'SPY', 2, 99)).toMatchObject({ option: 'put', con_id: 99 })
})

const OPTION = { expiration: '2026-10-22', strike: 101, right: 'C' as const, delta: 0.4, con_id: 5 }

test('describeContract reads the chosen contract', () => {
  expect(describeContract(OPTION)).toBe('Oct 22 · 101 C · Δ 0.40')
  expect(describeContract({ ...OPTION, strike: 5000.5, right: 'P', delta: -0.3 })).toBe(
    'Oct 22 · 5,000.5 P · Δ -0.30',
  )
})

test('describeCost reads the preview in en-US dollars', () => {
  expect(describeCost(PREVIEW)).toBe('2 × $100.00 = $200.00')
  expect(describeCost({ ...PREVIEW, quantity: 1500, entry: 12.5, cost: 18750 })).toBe(
    '1,500 × $12.50 = $18,750.00',
  )
})

test('describeCost of an option counts the 100 shares of each contract', () => {
  const option = { ...PREVIEW, entry: 1.42, quantity: 3, cost: 426, option: OPTION }
  expect(describeCost(option)).toBe('3 × $1.42 × 100 = $426.00')
})

describe('canConfirm', () => {
  const ready = { preview: PREVIEW, quantity: { type: 'blank' } as const, sending: false, mode: 'paper' } as const

  test('needs a preview of what is typed, and nothing in flight', () => {
    expect(canConfirm(ready)).toBe(true)
    expect(canConfirm({ ...ready, quantity: { type: 'quantity', value: 2 } })).toBe(true)
  })

  test('not without a preview, with an invalid quantity or while sending', () => {
    expect(canConfirm({ ...ready, preview: null })).toBe(false)
    expect(canConfirm({ ...ready, quantity: { type: 'invalid' } })).toBe(false)
    expect(canConfirm({ ...ready, sending: true })).toBe(false)
  })

  test('not while the account mode (PAPER / LIVE) is unknown', () => {
    expect(canConfirm({ ...ready, mode: null })).toBe(false)
    expect(canConfirm({ ...ready, mode: 'live' })).toBe(true)
  })
})

const row = (con_id: number, strike: number, reject: string | null = null): ChainContract => ({
  con_id,
  strike,
  bid: 1,
  ask: 1.1,
  spread: 0.1,
  delta: 0.4,
  volume: 1000,
  open_interest: 5000,
  reject,
})

const CHAIN: Chain = {
  selection: 'manual',
  spot: 100,
  auto_con_id: 12,
  expirations: [
    { expiration: '2026-10-22', contracts: [row(11, 99), row(12, 100), row(13, 101, 'volume 3 < 500')] },
    { expiration: '2026-10-23', contracts: [row(21, 99), row(22, 100)] },
  ],
}

describe('the chain the manual selection shows', () => {
  test('starts on the expiration and the row of the contract auto would buy', () => {
    expect(initialPick(CHAIN)).toEqual({ expiration: 0, conId: 12 })
    expect(initialPick({ ...CHAIN, auto_con_id: 22 })).toEqual({ expiration: 1, conId: 22 })
  })

  test('with no auto pick it starts on the strike nearest the spot of the first expiration', () => {
    expect(initialPick({ ...CHAIN, auto_con_id: null })).toEqual({ expiration: 0, conId: 12 })
  })

  test('arrows move the row within the expiration without wrapping', () => {
    expect(movePick(CHAIN, { expiration: 0, conId: 12 }, { type: 'row', step: 1 }).conId).toBe(13)
    expect(movePick(CHAIN, { expiration: 0, conId: 13 }, { type: 'row', step: 1 }).conId).toBe(13)
    expect(movePick(CHAIN, { expiration: 0, conId: 11 }, { type: 'row', step: -1 }).conId).toBe(11)
  })

  test('changing the expiration keeps the strike, or the nearest one', () => {
    expect(movePick(CHAIN, { expiration: 0, conId: 12 }, { type: 'expiration', step: 1 })).toEqual({
      expiration: 1,
      conId: 22,
    })
    expect(movePick(CHAIN, { expiration: 0, conId: 13 }, { type: 'expiration', step: 1 })).toEqual({
      expiration: 1,
      conId: 22,
    })
    expect(
      movePick(CHAIN, { expiration: 1, conId: 22 }, { type: 'expiration', step: 1 }).expiration,
    ).toBe(1)
  })

  test('keys: up and down rows, page up and down expirations', () => {
    expect(chainKey('ArrowDown')).toEqual({ type: 'row', step: 1 })
    expect(chainKey('ArrowUp')).toEqual({ type: 'row', step: -1 })
    expect(chainKey('PageDown')).toEqual({ type: 'expiration', step: 1 })
    expect(chainKey('PageUp')).toEqual({ type: 'expiration', step: -1 })
    expect(chainKey('a')).toBeNull()
  })

  test('the contract picked is found by its con_id, with the reason it fails a filter', () => {
    expect(pickedContract(CHAIN, { expiration: 0, conId: 13 })?.reject).toBe('volume 3 < 500')
    expect(pickedContract(CHAIN, { expiration: 0, conId: 99 })).toBeNull()
  })

  test('a missing quote shows --, the expiration reads like Oct 22', () => {
    expect(formatQuote(0)).toBe('--')
    expect(formatQuote(1.5)).toBe('1.50')
    expect(expirationLabel('2026-10-22')).toBe('Oct 22')
  })

  test('a chosen contract goes in the request', () => {
    expect(requestOf('call', 'SPY', null, 12)).toMatchObject({ option: 'call', con_id: 12 })
  })
})
