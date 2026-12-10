import { describe, expect, it } from 'vitest'
import { positionMenuAt, positionMenuItems } from './positionMenu.ts'
import type { OrderRow, PositionRow } from './types.ts'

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

describe('Create Bracket', () => {
  const stop = {
    ...row, con_id: 1, id: 2, order_id: 2, parent_id: null, side: 'SELL', qty: 10, remaining: 10, type: 'STP',
    limit: null, stop: 95, trail_amount: null, trail_percent: null, tif: 'GTC', status: 'Submitted',
    modifiable: true, resizable: true,
  } satisfies OrderRow
  const target = { ...stop, id: 3, order_id: 3, type: 'LMT', stop: null, limit: 110 } satisfies OrderRow

  it('is on while a leg is missing and off, saying why, with both on', () => {
    expect(positionMenuItems(row, [stop])[4].reason).toBeNull()
    expect(positionMenuItems(row, [stop, target])[4].reason).toBe(
      'It already has a stop and a take profit: drag their lines',
    )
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
