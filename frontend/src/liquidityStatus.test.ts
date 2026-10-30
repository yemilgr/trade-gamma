import { describe, expect, test } from 'vitest'
import { liquidityNotices } from './liquidityStatus.ts'
import type { LiquidityMessage } from './types.ts'

const message = (
  trades: LiquidityMessage['trades'],
  book: LiquidityMessage['book'] = 'off',
): LiquidityMessage => ({
  type: 'liquidity',
  symbol: 'SPY',
  book,
  trades,
})

describe('liquidityNotices', () => {
  test('says Level 1 is missing when IB refuses the trades for lack of a subscription', () => {
    expect(liquidityNotices(message('no-subscription'))).toEqual(['no bubbles: Level 1 missing'])
  })

  test("says IB's limit is why there are no bubbles", () => {
    expect(liquidityNotices(message('limit'))).toEqual(['no bubbles: IB limit'])
  })

  test('says Level II is missing when IB refuses the book for lack of a subscription', () => {
    expect(liquidityNotices(message('ok', 'no-subscription'))).toEqual(['no book: Level II missing'])
  })

  test("says IB's limit is why there is no book", () => {
    expect(liquidityNotices(message('ok', 'limit'))).toEqual(['no book: IB limit'])
  })

  test('says both, trades first, when IB refuses both', () => {
    expect(liquidityNotices(message('limit', 'no-subscription'))).toEqual([
      'no bubbles: IB limit',
      'no book: Level II missing',
    ])
  })

  test('says nothing of a book that is taken, or not meant to be', () => {
    expect(liquidityNotices(message('ok', 'ok'))).toEqual([])
    expect(liquidityNotices(message('ok', 'off'))).toEqual([])
  })

  test('says nothing of trades that are taken, or not meant to be', () => {
    expect(liquidityNotices(message('ok'))).toEqual([])
    expect(liquidityNotices(message('off'))).toEqual([])
  })

  test('says nothing before IB has been heard', () => {
    expect(liquidityNotices(null)).toEqual([])
  })
})
