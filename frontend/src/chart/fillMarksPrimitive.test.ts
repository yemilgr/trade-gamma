import { describe, expect, test } from 'vitest'
import { triangle } from './fillMarksPrimitive.ts'

describe('triangle', () => {
  test('a purchase points up with its apex at the price, below it', () => {
    expect(triangle(50, 100, 'BUY', 0)).toEqual([
      [50, 100],
      [45, 110],
      [55, 110],
    ])
  })

  test('a sale points down with its apex at the price, above it', () => {
    expect(triangle(50, 100, 'SELL', 0)).toEqual([
      [50, 100],
      [45, 90],
      [55, 90],
    ])
  })

  test('a stacked one sits farther from the price', () => {
    expect(triangle(50, 100, 'BUY', 1)[0]).toEqual([50, 112])
    expect(triangle(50, 100, 'SELL', 2)[0]).toEqual([50, 76])
  })
})
