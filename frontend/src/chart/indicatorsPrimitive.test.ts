import { describe, expect, test } from 'vitest'
import { labelAnchor, staggerLabel, strokePoints } from './indicatorsPrimitive.ts'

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

describe("a line's end label", () => {
  const line: [number, number][] = [
    [10, 50],
    [200, 40],
  ]

  test('ends at the last point, just above the line', () => {
    expect(labelAnchor(line, 30, 500)).toEqual({ left: 170, right: 200, y: 37 })
  })

  test('stays inside the plot', () => {
    const box = labelAnchor(line, 30, 190)
    expect(box?.right).toBe(186)
  })

  test('of a line with no points, is none', () => {
    expect(labelAnchor([], 30, 500)).toBeNull()
  })

  test('is nudged up from one it would sit on', () => {
    const first = labelAnchor(line, 30, 500)!
    const second = { ...first }
    expect(staggerLabel(second, [first])).toBe(first.y - 12)
    expect(staggerLabel({ ...first, left: 300, right: 330 }, [first])).toBe(first.y)
  })
})
