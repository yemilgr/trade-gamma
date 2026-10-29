import { describe, expect, test } from 'vitest'
import { strokePoints } from './indicatorsPrimitive.ts'

describe("a stretch's stroke", () => {
  test('goes through its points', () => {
    const points: [number, number][] = [
      [10, 50],
      [20, 40],
    ]
    expect(strokePoints(points, 4)).toEqual(points)
  })

  test('of a lone point, is a level tick across its candle', () => {
    expect(strokePoints([[10, 50]], 4)).toEqual([
      [6, 50],
      [14, 50],
    ])
  })

  test('of none, is nothing', () => {
    expect(strokePoints([], 4)).toEqual([])
  })
})
