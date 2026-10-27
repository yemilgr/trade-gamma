import { describe, expect, test } from 'vitest'
import {
  bubbleRadius,
  bubbleThreshold,
  bubbleTooltip,
  mergeGroups,
  timeX,
  type Group,
  type TimeAxis,
} from './liquidity.ts'

function group(volume: number, extra: Partial<Group> = {}): Group {
  return { time: 0, side: 'buy', venue: 'exchange', price: 100, volume, prints: 1, ...extra }
}

// Groups of these volumes
function groups(volumes: number[]): Group[] {
  return volumes.map((volume) => group(volume))
}

// 1, 2, … n
function upTo(n: number): number[] {
  return Array.from({ length: n }, (_, i) => i + 1)
}

describe('bubbleThreshold', () => {
  test('is none with fewer than 200 groups', () => {
    expect(bubbleThreshold(groups(upTo(199)))).toBeNull()
    expect(bubbleThreshold([])).toBeNull()
  })

  test('is the 99th percentile of the volumes, interpolated', () => {
    // Of 1 … 200, the 99th percentile is at 0.99 × 199 = 197.01 from the first: 198.01
    expect(bubbleThreshold(groups(upTo(200)))).toBeCloseTo(198.01)
  })

  test('does not depend on the order of the groups', () => {
    expect(bubbleThreshold(groups(upTo(200).reverse()))).toBeCloseTo(198.01)
  })

  test('counts the groups off exchange too', () => {
    const all = [...groups(upTo(199)), group(1000, { venue: 'off', side: null })]
    // 1 … 199 and 1000: 197.01 from the first, between 198 and 199
    expect(bubbleThreshold(all)).toBeCloseTo(198.01)
  })

  test('rises as larger groups arrive', () => {
    const before = bubbleThreshold(groups(upTo(200)))!
    const after = bubbleThreshold(groups([...upTo(200), ...Array(20).fill(5000)]))!
    expect(after).toBeGreaterThan(before)
  })
})

describe('bubbleRadius', () => {
  test('is 24 px for the largest group', () => {
    expect(bubbleRadius(5000, 5000)).toBe(24)
  })

  test('is never under 3 px', () => {
    expect(bubbleRadius(1, 1_000_000)).toBe(3)
  })

  test('doubles with 4 times the volume', () => {
    expect(bubbleRadius(4000, 10_000) / bubbleRadius(1000, 10_000)).toBeCloseTo(2)
  })
})

describe('timeX', () => {
  // Candles of 5 minutes at x = 100, 110 and 120, 10 px apart
  const axis: TimeAxis = {
    times: [1000, 1300, 1600],
    interval: 300,
    barSpacing: 10,
    xOf: (time) => 100 + ((time - 1000) / 300) * 10,
  }

  test('is the candles x at its start', () => {
    expect(timeX(1300, axis)).toBe(110)
  })

  test('is halfway between its candle and the next in the middle of it', () => {
    expect(timeX(1450, axis)).toBeCloseTo(115)
  })

  test('falls in the candle in progress when there is none yet', () => {
    // The last candle started at 1600 and ends at 1900: this is past it
    const x = timeX(1950, axis)!
    expect(x).toBeGreaterThanOrEqual(120)
    expect(x).toBeLessThanOrEqual(130)
  })

  test('is none before the first candle', () => {
    expect(timeX(900, axis)).toBeNull()
  })

  test('is none without candles', () => {
    expect(timeX(1000, { ...axis, times: [] })).toBeNull()
  })
})

describe('bubbleTooltip', () => {
  test('says when, which side, how much and at what price', () => {
    // 10:42:17 ET on 22 Oct 2026
    const time = Date.parse('2026-10-22T14:42:17Z') / 1000
    const lines = bubbleTooltip(group(12400, { time, price: 763.53, prints: 37 }))
    expect(lines).toEqual([
      '10:42:17 ET · compra',
      '12.400 acciones a 763,53',
      '9,47 M$ · 37 operaciones',
    ])
  })

  test('names each side, and off exchange', () => {
    expect(bubbleTooltip(group(1, { side: 'sell' }))[0]).toMatch(/· venta$/)
    expect(bubbleTooltip(group(1, { side: 'mid' }))[0]).toMatch(/· entre bid y ask$/)
    expect(bubbleTooltip(group(1, { side: null, venue: 'off' }))[0]).toMatch(/· fuera de bolsa$/)
  })

  test('says one trade in the singular', () => {
    expect(bubbleTooltip(group(1000, { prints: 1 }))[2]).toMatch(/· 1 operación$/)
  })
})

describe('mergeGroups', () => {
  test('keeps what was recorded and adds the live groups it lacks', () => {
    const recorded = [group(1, { time: 10 }), group(2, { time: 11 })]
    const live = [group(3, { time: 12 })]
    expect(mergeGroups(recorded, live)).toEqual([...recorded, ...live])
  })

  test('a live group with the same time, side and venue as a recorded one is the same', () => {
    const recorded = [group(1, { time: 10 }), group(2, { time: 10, side: 'sell' })]
    const live = [group(1, { time: 10 }), group(2, { time: 10, venue: 'off', side: null })]
    expect(mergeGroups(recorded, live)).toEqual([...recorded, live[1]])
  })

  test('live groups repeated among themselves count once', () => {
    const live = [group(1, { time: 10 }), group(1, { time: 10 })]
    expect(mergeGroups([], live)).toEqual([live[0]])
  })

  test('returns what was recorded itself when there is nothing live', () => {
    const recorded = [group(1)]
    expect(mergeGroups(recorded, [])).toBe(recorded)
  })
})
