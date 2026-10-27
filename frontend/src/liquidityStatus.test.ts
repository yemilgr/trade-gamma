import { describe, expect, test } from 'vitest'
import { liquidityNotices } from './liquidityStatus.ts'
import type { LiquidityMessage } from './types.ts'

const message = (trades: LiquidityMessage['trades']): LiquidityMessage => ({
  type: 'liquidity',
  symbol: 'SPY',
  book: 'off',
  trades,
})

describe('liquidityNotices', () => {
  test('says Level 1 is missing when IB refuses the trades for lack of a subscription', () => {
    expect(liquidityNotices(message('no-subscription'))).toEqual(['sin burbujas: falta Level 1'])
  })

  test("says IB's limit is why there are no bubbles", () => {
    expect(liquidityNotices(message('limit'))).toEqual(['sin burbujas: límite de IB'])
  })

  test('says nothing of trades that are taken, or not meant to be', () => {
    expect(liquidityNotices(message('ok'))).toEqual([])
    expect(liquidityNotices(message('off'))).toEqual([])
  })

  test('says nothing before IB has been heard', () => {
    expect(liquidityNotices(null)).toEqual([])
  })
})
