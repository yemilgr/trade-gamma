import { describe, expect, test } from 'vitest'
import {
  drag,
  drawingAt,
  drawingTime,
  drawingX,
  newHorizontalLine,
  newTrendLine,
  type DrawingCoords,
} from './drawings.ts'
import type { TimeAxis } from './liquidity.ts'

// Five-minute candles 10 px apart, the first at x 100: three, a gap (the
// close to the next open) and two more
const times = [1000, 1300, 1600, 5000, 5300]
const axis: TimeAxis = {
  times,
  interval: 300,
  barSpacing: 10,
  xOf: (time) => (times.includes(time) ? 100 + times.indexOf(time) * 10 : null),
}
// No candles: nothing places an instant
const noCandles: TimeAxis = { ...axis, times: [], xOf: () => null }

describe('an instant’s x, and an x’s instant', () => {

  test('inside a candle, its start’s plus the share of it gone by', () => {
    expect(drawingX(1150, axis)).toBe(105)
    expect(drawingX(1600, axis)).toBe(120)
  })

  test('in a gap between candles, at the end of the one before it', () => {
    expect(drawingX(3000, axis)).toBe(130)
    expect(drawingX(4999, axis)).toBe(130)
  })

  test('after the last candle, extrapolated over candles to come, with no end', () => {
    // In the candle in progress, and three and a half candles on
    expect(drawingX(5450, axis)).toBe(145)
    expect(drawingX(6350, axis)).toBe(175)
    // A thousand candles on
    expect(drawingX(5300 + 300 * 1000, axis)).toBe(10_140)
  })

  test('before the first candle, extrapolated over candles before it', () => {
    expect(drawingX(400, axis)).toBe(80)
  })

  test('is none with no candles', () => {
    expect(drawingX(1000, noCandles)).toBeNull()
    expect(drawingTime(100, noCandles)).toBeNull()
  })

  test('an x’s instant: in a candle, its start plus the share of it', () => {
    expect(drawingTime(105, axis)).toBe(1150)
    // The end of the candle before a gap is the start of the one after it
    expect(drawingTime(130, axis)).toBe(5000)
  })

  test('an x’s instant past the last candle is in the future; before the first, in the past', () => {
    expect(drawingTime(175, axis)).toBe(6350)
    expect(drawingTime(80, axis)).toBe(400)
  })

  test('each is the other’s inverse outside the gaps', () => {
    for (const time of [-2000, 400, 1000, 1150, 1899, 5000, 5299, 5450, 6350, 400_000]) {
      expect(drawingTime(drawingX(time, axis)!, axis)).toBeCloseTo(time, 6)
    }
  })
})

describe('a new horizontal line', () => {
  test('is at the price clicked, to the cent', () => {
    expect(newHorizontalLine('a', 763.5349)).toEqual({ id: 'a', kind: 'hline', price: 763.53 })
    expect(newHorizontalLine('b', 763.535001).price).toBe(763.54)
  })

  test('has no float residue', () => {
    expect(newHorizontalLine('a', 0.349).price).toBe(0.35)
  })
})

describe('dragging a horizontal line by its body', () => {
  const line = newHorizontalLine('a', 763.53)

  test('moves its price as far as the pointer moved, to the cent', () => {
    // Grabbed a little off the line: it doesn't jump to the pointer
    const moved = drag(line, 'body', { time: null, price: 763.6 }, { time: null, price: 765.1234 }, axis)
    expect(moved).toEqual({ id: 'a', kind: 'hline', price: 765.05 })
  })

  test('leaves the line it was given as it was', () => {
    drag(line, 'body', { time: null, price: 763.53 }, { time: null, price: 700 }, axis)
    expect(line.price).toBe(763.53)
  })
})

describe('a new trend line', () => {
  test('is from the first point to the second, to the cent and the second', () => {
    const line = newTrendLine('t', { time: 1150.4, price: 760.004 }, { time: 6350.6, price: 762.126 })
    expect(line).toEqual({
      id: 't',
      kind: 'trend',
      points: [
        { time: 1150, price: 760 },
        { time: 6351, price: 762.13 },
      ],
    })
  })
})

describe('dragging a trend line', () => {
  // From the first candle at 760 to the third's at 762
  const line = newTrendLine('t', { time: 1000, price: 760 }, { time: 1600, price: 762 })

  test('by its first end moves that point as far as the pointer moved, and not the other', () => {
    // Grabbed a little off it: it doesn't jump to the pointer
    const moved = drag(line, 'point1', { time: 1010, price: 760.1 }, { time: 1310, price: 761.6 }, axis)
    expect(moved).toEqual({
      ...line,
      points: [
        { time: 1300, price: 761.5 },
        { time: 1600, price: 762 },
      ],
    })
  })

  test('by its second end moves that point, out to the future too', () => {
    const moved = drag(line, 'point2', { time: 1600, price: 762 }, { time: 6350, price: 765 }, axis)
    expect(moved).toEqual({
      ...line,
      points: [
        { time: 1000, price: 760 },
        { time: 6350, price: 765 },
      ],
    })
  })

  test('by its body moves both points, by candles: across a gap, the candle after it', () => {
    // One candle on and a dollar up: the second point, the gap's last candle,
    // goes to the first after the gap
    const moved = drag(line, 'body', { time: 1150, price: 761 }, { time: 1450, price: 762 }, axis)
    expect(moved).toEqual({
      ...line,
      points: [
        { time: 1300, price: 761 },
        { time: 5000, price: 763 },
      ],
    })
  })

  test('keeps the points to the cent and the second', () => {
    const moved = drag(line, 'point1', { time: 1000, price: 760 }, { time: 1100.3, price: 760.004 }, axis)
    expect(moved).toMatchObject({ points: [{ time: 1100, price: 760 }, line.points[1]] })
  })

  test('with no candles, moves its prices alone', () => {
    const moved = drag(line, 'body', { time: null, price: 761 }, { time: null, price: 762 }, noCandles)
    expect(moved).toMatchObject({
      points: [
        { time: 1000, price: 761 },
        { time: 1600, price: 763 },
      ],
    })
  })

  test('leaves the line it was given as it was', () => {
    drag(line, 'body', { time: 1000, price: 760 }, { time: 5300, price: 700 }, axis)
    expect(line.points).toEqual([
      { time: 1000, price: 760 },
      { time: 1600, price: 762 },
    ])
  })
})

describe('the drawing under the pointer', () => {
  // 10 px a dollar, 800 at the top; a pixel each 10 s; the candles 600 px wide
  const coords: DrawingCoords = {
    priceY: (price) => (800 - price) * 10,
    timeX: (time) => time / 10,
    reach: 600,
  }
  const low = newHorizontalLine('low', 760)
  const high = newHorizontalLine('high', 761)

  test('is a line within 5 px of the pointer, by its body', () => {
    // The line at y 400
    expect(drawingAt([low], 300, 404.9, coords, null)).toEqual({ drawing: low, handle: 'body' })
    expect(drawingAt([low], 300, 395.1, coords, null)).toEqual({ drawing: low, handle: 'body' })
  })

  test('is none further than 5 px', () => {
    expect(drawingAt([low], 300, 405.1, coords, null)).toBeNull()
    expect(drawingAt([low], 300, 394.9, coords, null)).toBeNull()
  })

  test('is none over the bars’ strip, right of the candles', () => {
    expect(drawingAt([low], 601, 400, coords, null)).toBeNull()
  })

  test('is a line off the price scale none', () => {
    const offScale = { ...coords, priceY: () => null }
    expect(drawingAt([low], 300, 400, offScale, null)).toBeNull()
  })

  test('of two, the one drawn over the other: the last', () => {
    // 760 at 400 and 761 at 390: 395 is 5 px from both
    expect(drawingAt([low, high], 300, 395, coords, null)?.drawing).toBe(high)
    expect(drawingAt([high, low], 300, 395, coords, null)?.drawing).toBe(low)
  })

  test('of two, the selected one first', () => {
    expect(drawingAt([low, high], 300, 395, coords, 'low')?.drawing).toBe(low)
  })

  describe('of a trend line', () => {
    // Level at y 200, from x 100 to x 300
    const level = newTrendLine('level', { time: 1000, price: 780 }, { time: 3000, price: 780 })
    // Down at 45°, from (100, 200) to (300, 400)
    const slope = newTrendLine('slope', { time: 1000, price: 780 }, { time: 3000, price: 760 })

    test('is its body within 5 px of the segment', () => {
      expect(drawingAt([level], 200, 204.9, coords, null)).toEqual({ drawing: level, handle: 'body' })
      expect(drawingAt([level], 200, 205.1, coords, null)).toBeNull()
      // 4.2 px off the slope, square to it, and 5.7 px
      expect(drawingAt([slope], 203, 297, coords, null)).toEqual({ drawing: slope, handle: 'body' })
      expect(drawingAt([slope], 204, 296, coords, null)).toBeNull()
    })

    test('is none past its ends, on the line they’d make', () => {
      expect(drawingAt([level], 310, 200, coords, null)).toBeNull()
      expect(drawingAt([level], 90, 200, coords, null)).toBeNull()
      expect(drawingAt([slope], 320, 420, coords, null)).toBeNull()
    })

    test('is an end within 5 px of it, before the body there', () => {
      expect(drawingAt([level], 102, 200, coords, null)).toEqual({ drawing: level, handle: 'point1' })
      expect(drawingAt([level], 304, 203, coords, null)).toEqual({ drawing: level, handle: 'point2' })
      expect(drawingAt([slope], 297, 400, coords, null)).toEqual({ drawing: slope, handle: 'point2' })
    })

    test('is none over the bars’ strip, though it reaches into it', () => {
      const long = newTrendLine('long', { time: 1000, price: 780 }, { time: 7000, price: 780 })
      expect(drawingAt([long], 500, 200, coords, null)?.handle).toBe('body')
      expect(drawingAt([long], 650, 200, coords, null)).toBeNull()
    })

    test('is none with no candles to place it', () => {
      const noTimes = { ...coords, timeX: () => null }
      expect(drawingAt([level], 200, 200, noTimes, null)).toBeNull()
    })
  })
})
