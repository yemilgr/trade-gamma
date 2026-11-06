import { describe, expect, test } from 'vitest'
import {
  canConfirm,
  describeContract,
  describeCost,
  openTitle,
  requestOf,
  opensFromKey,
  parseQuantity,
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
  test('needs a preview of what is typed, and nothing in flight', () => {
    expect(canConfirm({ preview: PREVIEW, quantity: { type: 'blank' }, sending: false })).toBe(true)
    expect(
      canConfirm({ preview: PREVIEW, quantity: { type: 'quantity', value: 2 }, sending: false }),
    ).toBe(true)
  })

  test('not without a preview, with an invalid quantity or while sending', () => {
    expect(canConfirm({ preview: null, quantity: { type: 'blank' }, sending: false })).toBe(false)
    expect(
      canConfirm({ preview: PREVIEW, quantity: { type: 'invalid' }, sending: false }),
    ).toBe(false)
    expect(canConfirm({ preview: PREVIEW, quantity: { type: 'blank' }, sending: true })).toBe(false)
  })
})
