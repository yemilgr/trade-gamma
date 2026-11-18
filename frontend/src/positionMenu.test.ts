import { describe, expect, it } from 'vitest'
import { positionMenuAt, positionMenuItems } from './positionMenu.ts'
import type { PositionRow } from './types.ts'

const row = {
  id: 1, symbol: 'SPY', sec_type: 'STK', underlying: 'SPY', expiry: null, strike: null, right: null,
  qty: 10, avg_price: 100, cost: 1000, market_value: 1000, unrealized: -5, unrealized_pct: -0.5,
  realized: null, realized_pct: null,
} satisfies PositionRow

describe('positionMenuItems', () => {
  it('lists every action of the holding', () => {
    expect(positionMenuItems(row, []).map((item) => item.label)).toEqual([
      'Close', 'Close Half', 'BE Stop', 'BE Trail', 'Create Bracket',
    ])
  })
  it('gives the reason the break-even actions are off, and leaves the others on', () => {
    const items = positionMenuItems(row, [])
    expect(items.filter((item) => item.reason !== null).map((item) => item.label)).toEqual(['BE Stop', 'BE Trail'])
    expect(items[2].reason).toBe('Not in profit yet')
  })
  it('has them on in profit', () => {
    expect(positionMenuItems({ ...row, unrealized: 10 }, []).every((item) => item.reason === null)).toBe(true)
  })
})

describe('positionMenuAt', () => {
  it('opens at the click', () => {
    expect(positionMenuAt({ x: 100, y: 50 }, { width: 1000, height: 800 }, 5)).toEqual({ left: 100, top: 50 })
  })
  it('moves back in from the right and bottom edges', () => {
    expect(positionMenuAt({ x: 990, y: 790 }, { width: 1000, height: 800 }, 5)).toEqual({ left: 810, top: 652 })
  })
})
