import { describe, expect, test } from 'vitest'
import { IndicatorsPrimitive, labelAnchor, staggerLabel, strokePoints } from './indicatorsPrimitive.ts'
import { INDICATORS } from '../indicators.ts'
import type { Candle } from '../types.ts'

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

describe("an internal's live value", () => {
  // Thursday 22 Oct 2026, 09:30 ET, 5-minute candles
  const OPEN = Date.UTC(2026, 9, 22, 13, 30) / 1000
  const candles: Candle[] = [0, 1, 2].map((i) => ({
    time: OPEN + i * 300,
    open: 1,
    high: 1,
    low: 1,
    close: 1,
    volume: null,
  }))
  const layers = (ids: string[]) =>
    Object.fromEntries(INDICATORS.map(({ id }) => [id, ids.includes(id)])) as Parameters<
      IndicatorsPrimitive['setIndicators']
    >[0]
  const make = (on: string[]) => {
    const primitive = new IndicatorsPrimitive(() => {})
    primitive.setCandles(candles, '5m')
    primitive.setIndicators(layers(on), {} as never)
    return primitive
  }

  test('of an internal that is not on, is ignored', () => {
    expect(make(['trin']).updateInternal('tick', { time: OPEN + 600, value: 5 })).toBeNull()
  })

  test('on a lane with no point on the last candle works the lane out again', () => {
    const primitive = make(['tick'])
    expect(primitive.updateInternal('tick', { time: OPEN + 600, value: 5 })).toBe('all')
    expect(primitive.paneIndicators()[0].segments.flat().at(-1)).toEqual({ time: OPEN + 600, value: 5, open: 5, high: 5, low: 5 })
  })

  test('the live candle grows from its ticks: the first is its open, the extremes its high and low, the last its close', () => {
    const primitive = make(['tick'])
    primitive.updateInternal('tick', { time: OPEN + 600, value: 5 })
    primitive.updateInternal('tick', { time: OPEN + 610, value: 40 })
    primitive.updateInternal('tick', { time: OPEN + 620, value: -8 })
    primitive.updateInternal('tick', { time: OPEN + 630, value: 12 })
    expect(primitive.paneIndicators()[0].segments.flat().at(-1)).toEqual({
      time: OPEN + 600,
      value: 12,
      open: 5,
      high: 40,
      low: -8,
    })
  })

  test('on a lane with a point on the last candle changes that point alone', () => {
    const primitive = make(['tick'])
    primitive.updateInternal('tick', { time: OPEN + 600, value: 5 })
    const [lane] = primitive.paneIndicators()
    expect(primitive.updateInternal('tick', { time: OPEN + 620, value: 9 })).toEqual({
      time: OPEN + 600,
      value: 9,
    })
    expect(primitive.paneIndicators()[0]).toBe(lane)
    expect(lane.segments.flat().at(-1)?.value).toBe(9)
  })
})
