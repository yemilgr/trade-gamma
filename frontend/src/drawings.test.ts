import { describe, expect, test } from 'vitest'
import {
  setColor,
  isStyleable,
  isLocked,
  setWidth,
  setStyle,
  toggleLocked,
  strokeOf,
  duplicate,
  candleStart,
  drag,
  drawingAt,
  drawingTime,
  drawingX,
  newHorizontalLine,
  measureLabels,
  newPosition,
  newRectangle,
  newTrendLine,
  rectHandles,
  rectPixels,
  trendLinePixels,
  trendPixels,
  type TrendLine,
  toggleExtended,
  type Rectangle,
  positionLabels,
  type DrawingCoords,
  type Position,
} from './drawings.ts'
import type { TimeAxis } from './liquidity.ts'

// Five-minute candles 10 px apart, the first at x 100: three, a gap (the
// close to the next open) and two more
const times = [1000, 1300, 1600, 5000, 5300]
const axis: TimeAxis = {
  times,
  ends: times.map((time) => time + 300),
  interval: 300,
  barSpacing: 10,
  xOf: (time) => (times.includes(time) ? 100 + times.indexOf(time) * 10 : null),
}
// No candles: nothing places an instant
const noCandles: TimeAxis = { ...axis, times: [], ends: [], xOf: () => null }

describe('an instant’s x, and an x’s instant', () => {

  test('when the last candle is shorter than its interval, by its own length and then by whole ones', () => {
    // The 1h candle of 9:30, alone: it ends at 10:00
    const open: TimeAxis = {
      times: [34_200],
      ends: [36_000],
      interval: 3600,
      barSpacing: 10,
      xOf: (time) => (time === 34_200 ? 100 : null),
    }
    expect(drawingX(35_100, open)).toBe(105)
    expect(drawingX(36_000, open)).toBe(110)
    expect(drawingX(37_800, open)).toBe(115)
    expect(drawingX(30_600, open)).toBe(90)
    for (const time of [30_600, 34_200, 35_100, 36_000, 37_800]) {
      expect(drawingTime(drawingX(time, open)!, open)).toBeCloseTo(time)
    }
    expect(candleStart(35_999, open)).toBe(34_200)
    expect(candleStart(39_599, open)).toBe(36_000)
    expect(candleStart(39_600, open)).toBe(39_600)
  })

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
  // 10 px a dollar, 800 at the top; a pixel each 10 s
  const coords: DrawingCoords = {
    priceY: (price) => (800 - price) * 10,
    timeX: (time) => time / 10,
    candleX: (time) => time / 10,
    width: 500,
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

  test('is a line over the bars’ strip too, right of the candles', () => {
    expect(drawingAt([low], 900, 400, coords, null)).toEqual({ drawing: low, handle: 'body' })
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

    test('is its body over the bars’ strip too, where it reaches into it', () => {
      const long = newTrendLine('long', { time: 1000, price: 780 }, { time: 7000, price: 780 })
      expect(drawingAt([long], 650, 200, coords, null)?.handle).toBe('body')
    })

    test('is none with no candles to place it', () => {
      const noTimes = { ...coords, timeX: () => null }
      expect(drawingAt([level], 200, 200, noTimes, null)).toBeNull()
    })
  })

  describe('of a position', () => {
    // A long one from x 100 to x 300: its entry at y 200, its target's box
    // up to y 100, its stop's down to y 250
    const long: Position = { id: 'p', kind: 'long', entry: 780, stop: 775, target: 790, start: 1000, end: 3000 }
    // A short one: its target's box below the entry, its stop's above
    const short: Position = { ...long, kind: 'short', stop: 785, target: 770 }

    test('is its body inside either box', () => {
      expect(drawingAt([long], 200, 150, coords, null)).toEqual({ drawing: long, handle: 'body' })
      expect(drawingAt([long], 200, 230, coords, null)).toEqual({ drawing: long, handle: 'body' })
      expect(drawingAt([short], 200, 290, coords, null)).toEqual({ drawing: short, handle: 'body' })
      expect(drawingAt([short], 200, 160, coords, null)).toEqual({ drawing: short, handle: 'body' })
    })

    test('is none outside the boxes', () => {
      expect(drawingAt([long], 200, 260, coords, null)).toBeNull()
      expect(drawingAt([long], 200, 90, coords, null)).toBeNull()
      expect(drawingAt([long], 310, 150, coords, null)).toBeNull()
      expect(drawingAt([long], 90, 150, coords, null)).toBeNull()
    })

    test('is a handle within 5 px of it, before the body there', () => {
      // The entry, the stop and the target on the left edge, the end on the
      // right one at the entry's height
      expect(drawingAt([long], 102, 203, coords, null)).toEqual({ drawing: long, handle: 'entry' })
      expect(drawingAt([long], 100, 247, coords, null)).toEqual({ drawing: long, handle: 'stop' })
      expect(drawingAt([long], 104, 100, coords, null)).toEqual({ drawing: long, handle: 'target' })
      expect(drawingAt([long], 297, 200, coords, null)).toEqual({ drawing: long, handle: 'end' })
      expect(drawingAt([short], 100, 300, coords, null)).toEqual({ drawing: short, handle: 'target' })
    })

    test('is its body over the bars’ strip too, where it reaches into it', () => {
      const far = { ...long, end: 7000 }
      expect(drawingAt([far], 650, 150, coords, null)?.handle).toBe('body')
    })

    test('is none with no candles to place it', () => {
      const noTimes = { ...coords, timeX: () => null }
      expect(drawingAt([long], 200, 150, noTimes, null)).toBeNull()
    })
  })
})

describe('a new position', () => {
  // Prices from 750 to 770 on screen, five-minute candles: X is 2 dollars
  const view = { low: 750, high: 770, interval: 300 }

  test('a long one: its entry and start where clicked, the stop X below, the target 2X above, 20 candles wide', () => {
    expect(newPosition('p', 'long', { time: 1150, price: 763.53 }, view)).toEqual({
      id: 'p',
      kind: 'long',
      entry: 763.53,
      stop: 761.53,
      target: 767.53,
      start: 1150,
      end: 1150 + 20 * 300,
    })
  })

  test('a short one: the stop X above, the target 2X below', () => {
    expect(newPosition('p', 'short', { time: 1150, price: 763.53 }, view)).toMatchObject({
      kind: 'short',
      entry: 763.53,
      stop: 765.53,
      target: 759.53,
    })
  })

  test('is in proportion to the prices on screen, whatever the zoom', () => {
    // 4 dollars on screen: 0.40 and 0.80
    const close = newPosition('p', 'long', { time: 1150, price: 763.53 }, { low: 762, high: 766, interval: 60 })
    expect(close).toMatchObject({ stop: 763.13, target: 764.33, end: 1150 + 20 * 60 })
  })

  test('is to the cent and the second, its R:R 2 still', () => {
    // X = 0.1234, 0.12 to the cent: the target 0.24 away, twice the stop
    const position = newPosition('p', 'long', { time: 1150.6, price: 100.004 }, { low: 100, high: 101.234, interval: 300 })
    expect(position).toMatchObject({ entry: 100, stop: 99.88, target: 100.24, start: 1151, end: 1151 + 6000 })
  })

  test('keeps its stop a cent away at least, with almost no prices on screen', () => {
    const position = newPosition('p', 'short', { time: 1000, price: 10 }, { low: 10, high: 10.01, interval: 300 })
    expect(position).toMatchObject({ entry: 10, stop: 10.01, target: 9.98 })
  })
})

describe('a position’s labels', () => {
  test('a long one: the target up, the stop down, each in % of the entry, and its R:R', () => {
    const long = newPosition('p', 'long', { time: 0, price: 763.53 }, { low: 751.53, high: 763.53, interval: 60 })
    expect(positionLabels(long)).toEqual({
      target: 'TP 765.93 · +2.40 (0.31%)',
      stop: 'SL 762.33 · −1.20 (0.16%)',
      rr: 'R:R 2.00',
    })
  })

  test('a short one: the target down, the stop up', () => {
    const short = { id: 'p', kind: 'short' as const, entry: 100, stop: 101.5, target: 95.5, start: 0, end: 60 }
    expect(positionLabels(short)).toEqual({
      target: 'TP 95.50 · −4.50 (4.50%)',
      stop: 'SL 101.50 · +1.50 (1.50%)',
      rr: 'R:R 3.00',
    })
  })

  test('the R:R to two decimals, and prices in en-US', () => {
    const long = { id: 'p', kind: 'long' as const, entry: 5800, stop: 5797, target: 5804, start: 0, end: 60 }
    expect(positionLabels(long)).toEqual({
      target: 'TP 5,804.00 · +4.00 (0.07%)',
      stop: 'SL 5,797.00 · −3.00 (0.05%)',
      rr: 'R:R 1.33',
    })
  })
})

describe('dragging a position', () => {
  // A long one from the first candle to the third, at 760, its stop a dollar
  // below and its target two above; a short one the other way round
  const long: Position = { id: 'p', kind: 'long', entry: 760, stop: 759, target: 762, start: 1000, end: 1600 }
  const short: Position = { ...long, kind: 'short', stop: 761, target: 758 }
  const at = (time: number, price: number) => ({ time, price })

  test('by its entry moves the entry’s price and the start, and nothing else', () => {
    // Grabbed a little off it: it doesn't jump to the pointer
    const moved = drag(long, 'entry', at(1010, 760.1), at(1310, 760.6), axis)
    expect(moved).toEqual({ ...long, entry: 760.5, start: 1300 })
  })

  test('by its stop or its target moves that price alone', () => {
    expect(drag(long, 'stop', at(1000, 759), at(1600, 758.25), axis)).toEqual({ ...long, stop: 758.25 })
    expect(drag(long, 'target', at(1000, 762), at(1300, 763.5), axis)).toEqual({ ...long, target: 763.5 })
    expect(drag(short, 'stop', at(1000, 761), at(1000, 761.75), axis)).toEqual({ ...short, stop: 761.75 })
  })

  test('by its end moves the end alone, by candles: out to the future too', () => {
    // Two candles on: across the gap, to the last candle
    expect(drag(long, 'end', at(1600, 761), at(5300, 700), axis)).toEqual({ ...long, end: 5300 })
    // Four candles past the last
    expect(drag(long, 'end', at(1600, 761), at(6500, 761), axis)).toEqual({ ...long, end: 6500 })
  })

  test('by its body moves all of it, in price and in time', () => {
    // One candle on and a dollar up: the end, the gap's last candle, goes to
    // the first after the gap
    const moved = drag(long, 'body', at(1150, 761), at(1450, 762), axis)
    expect(moved).toEqual({ ...long, entry: 761, stop: 760, target: 763, start: 1300, end: 5000 })
  })

  test('keeps a long one’s stop and target a cent from its entry, dragged past it', () => {
    expect(drag(long, 'stop', at(1000, 759), at(1000, 765), axis)).toMatchObject({ stop: 759.99 })
    expect(drag(long, 'target', at(1000, 762), at(1000, 700), axis)).toMatchObject({ target: 760.01 })
  })

  test('keeps a short one’s stop and target a cent from its entry, dragged past it', () => {
    expect(drag(short, 'stop', at(1000, 761), at(1000, 700), axis)).toMatchObject({ stop: 760.01 })
    expect(drag(short, 'target', at(1000, 758), at(1000, 765), axis)).toMatchObject({ target: 759.99 })
  })

  test('keeps its entry from crossing its stop or its target', () => {
    expect(drag(long, 'entry', at(1000, 760), at(1000, 770), axis)).toMatchObject({
      entry: 761.99,
      stop: 759,
      target: 762,
    })
    expect(drag(long, 'entry', at(1000, 760), at(1000, 750), axis)).toMatchObject({ entry: 759.01 })
    expect(drag(short, 'entry', at(1000, 760), at(1000, 770), axis)).toMatchObject({
      entry: 760.99,
      stop: 761,
      target: 758,
    })
    expect(drag(short, 'entry', at(1000, 760), at(1000, 750), axis)).toMatchObject({ entry: 758.01 })
  })

  test('keeps its end a candle after its start at least, and its start a candle before its end', () => {
    expect(drag(long, 'end', at(1600, 760), at(400, 760), axis)).toMatchObject({ start: 1000, end: 1300 })
    expect(drag(long, 'entry', at(1000, 760), at(5300, 760), axis)).toMatchObject({ start: 1300, end: 1600 })
  })

  test('narrower than a candle (drawn at a finer interval) keeps its width at least, not a candle’s', () => {
    // A minute wide, at five-minute candles
    const narrow: Position = { ...long, start: 1000, end: 1060 }
    // Its entry moved in price alone: its start stays
    expect(drag(narrow, 'entry', at(1000, 760), at(1000, 760.5), axis)).toEqual({ ...narrow, entry: 760.5 })
    // Its end moved a little, or back past its start: no jump to a candle on
    expect(drag(narrow, 'end', at(1060, 760), at(1090, 760), axis)).toEqual({ ...narrow, end: 1090 })
    expect(drag(narrow, 'end', at(1060, 760), at(400, 760), axis)).toEqual(narrow)
    expect(drag(narrow, 'entry', at(1000, 760), at(1300, 760), axis)).toEqual(narrow)
  })

  test('keeps it to the cent and the second', () => {
    const moved = drag(long, 'body', at(1000, 760), at(1100.3, 760.004), axis)
    expect(moved).toMatchObject({ entry: 760, stop: 759, target: 762, start: 1100, end: 1700 })
  })

  test('with no candles, moves its prices alone', () => {
    expect(drag(long, 'body', at(1000, 760), { time: null, price: 761 }, noCandles)).toEqual({
      ...long,
      entry: 761,
      stop: 760,
      target: 763,
    })
  })

  test('leaves the position it was given as it was', () => {
    drag(long, 'body', at(1000, 760), at(5300, 700), axis)
    expect(long).toEqual({ id: 'p', kind: 'long', entry: 760, stop: 759, target: 762, start: 1000, end: 1600 })
  })
})

describe('a rectangle', () => {
  test('stretches across the pane on a double click and back to its size on another', () => {
    const rect = newRectangle('r', { time: 1000, price: 760 }, { time: 1600, price: 764 })
    const wide = toggleExtended(rect) as Rectangle
    expect(wide.extended).toBe(true)
    const coords: DrawingCoords = { priceY: (p) => (800 - p) * 10, timeX: (t) => t / 10, candleX: (t) => t / 10, width: 500 }
    expect(rectPixels(wide, coords)).toMatchObject({ left: 0, right: 500, top: 360, bottom: 400 })
    expect(rectPixels(toggleExtended(wide) as Rectangle, coords)).toMatchObject({ left: 100, right: 160 })
    expect((toggleExtended(toggleExtended(rect)) as Rectangle).points).toEqual(rect.points)
  })

  // Between the first candle at 760 and the third's at 764; 10 px a dollar,
  // 800 at the top, a pixel each 10 s
  const coords: DrawingCoords = {
    priceY: (price) => (800 - price) * 10,
    timeX: (time) => time / 10,
    candleX: (time) => time / 10,
    width: 500,
  }
  const rect = newRectangle('r', { time: 1000, price: 760 }, { time: 1600, price: 764 })

  test('is made to the second and the tick', () => {
    const made = newRectangle('r', { time: 1000.4, price: 760.004 }, { time: 1600.6, price: 764.126 })
    expect(made).toEqual({
      id: 'r',
      kind: 'rect',
      points: [
        { time: 1000, price: 760 },
        { time: 1601, price: 764.13 },
      ],
    })
  })

  test('is on screen between its corners, in any order', () => {
    const turned = newRectangle('r', { time: 1600, price: 764 }, { time: 1000, price: 760 })
    expect(rectPixels(rect, coords)).toEqual({ left: 100, right: 160, top: 360, bottom: 400 })
    expect(rectPixels(turned, coords)).toEqual(rectPixels(rect, coords))
  })

  test('is not on screen with no candle or no price scale to place it', () => {
    expect(rectPixels(rect, { ...coords, timeX: () => null })).toBeNull()
    expect(rectPixels(rect, { ...coords, priceY: () => null })).toBeNull()
  })

  test('has a handle on each corner and the middle of each side', () => {
    const handles = Object.fromEntries(rectHandles({ left: 100, right: 160, top: 360, bottom: 400 }))
    expect(handles).toEqual({
      nw: { x: 100, y: 360 },
      n: { x: 130, y: 360 },
      ne: { x: 160, y: 360 },
      e: { x: 160, y: 380 },
      se: { x: 160, y: 400 },
      s: { x: 130, y: 400 },
      sw: { x: 100, y: 400 },
      w: { x: 100, y: 380 },
    })
  })

  test('under the pointer: a handle before its body, nothing outside', () => {
    expect(drawingAt([rect], 101, 361, coords, null)).toEqual({ drawing: rect, handle: 'nw' })
    expect(drawingAt([rect], 160, 381, coords, null)).toEqual({ drawing: rect, handle: 'e' })
    expect(drawingAt([rect], 130, 399, coords, null)).toEqual({ drawing: rect, handle: 's' })
    expect(drawingAt([rect], 120, 375, coords, null)).toEqual({ drawing: rect, handle: 'body' })
    expect(drawingAt([rect], 90, 375, coords, null)).toBeNull()
    expect(drawingAt([rect], 120, 420, coords, null)).toBeNull()
  })

  describe('dragged', () => {
    const at = (time: number, price: number) => ({ time, price })

    test('by a side moves that edge alone, as many candles as the pointer did', () => {
      // The right side from the third candle to the fourth, which is a gap away
      const moved = drag(rect, 'e', at(1600, 762), at(5000, 762), axis)
      expect(moved).toEqual({
        ...rect,
        points: [at(1000, 764), at(5000, 760)],
      })
    })

    test('by the top side moves the highest price alone', () => {
      const moved = drag(rect, 'n', at(1300, 764), at(1300, 765.5), axis)
      expect(moved).toEqual({ ...rect, points: [at(1000, 765.5), at(1600, 760)] })
    })

    test('by a corner moves the two edges it is on', () => {
      const moved = drag(rect, 'sw', at(1000, 760), at(1300, 759), axis)
      expect(moved).toEqual({ ...rect, points: [at(1300, 764), at(1600, 759)] })
    })

    test('by its body moves all of it a candle on, which across a gap lands in the next session', () => {
      const moved = drag(rect, 'body', at(1300, 762), at(1600, 763), axis)
      expect(moved).toEqual({ ...rect, points: [at(1300, 765), at(5000, 761)] })
    })

    test('past the opposite edge turns it over, kept first corner top left', () => {
      // The left side dragged two candles right, past the right one
      const moved = drag(rect, 'w', at(1000, 762), at(5000, 762), axis)
      expect(moved).toEqual({ ...rect, points: [at(1600, 764), at(5000, 760)] })
    })

    test('leaves the rectangle given as it was', () => {
      const before = structuredClone(rect)
      drag(rect, 'body', at(1300, 762), at(1600, 763), axis)
      expect(rect).toEqual(before)
    })
  })
})

describe('a measure’s labels', () => {
  const at = (time: number, price: number) => ({ time, price })

  test('say the change in dollars and in % of the first point, and the candles and time between', () => {
    expect(measureLabels({ first: at(1000, 760), second: at(1600, 762.4) }, axis)).toEqual({
      change: '+2.40 (0.32%)',
      span: '2 bars · 10m',
    })
  })

  test('are signed with a true minus going down, and count the same going back in time', () => {
    expect(measureLabels({ first: at(1600, 762.4), second: at(1000, 760) }, axis)).toEqual({
      change: '−2.40 (0.31%)',
      span: '2 bars · 10m',
    })
  })

  test('count candles across a gap between sessions, not its hours', () => {
    expect(measureLabels({ first: at(1600, 760), second: at(5000, 760) }, axis).span).toBe('1 bar · 5m')
  })

  test('say hours and minutes, and 0 bars for two points on one x', () => {
    const wide: TimeAxis = { ...axis, interval: 3600 }
    expect(measureLabels({ first: at(1000, 760), second: at(5000, 760) }, wide).span).toBe('3 bars · 3h')
    expect(measureLabels({ first: at(1000, 760), second: at(1000, 761) }, axis)).toEqual({
      change: '+1.00 (0.13%)',
      span: '0 bars · 0m',
    })
    const half: TimeAxis = { ...axis, interval: 1200 }
    expect(measureLabels({ first: at(1000, 760), second: at(1600, 760) }, half).span).toBe('2 bars · 40m')
  })

  test('count no candles with none to place them', () => {
    expect(measureLabels({ first: at(1000, 760), second: at(1600, 761) }, noCandles).span).toBe('0 bars · 0m')
  })
})

describe('an extended trend line', () => {
  const coords: DrawingCoords = { priceY: (p) => (800 - p) * 10, timeX: (t) => t / 10, candleX: (t) => t / 10, width: 500 }
  const trend = newTrendLine('t', { time: 1000, price: 760 }, { time: 2000, price: 762 })

  test('is carried on to both edges of the pane at its slope, and back', () => {
    const wide = toggleExtended(trend) as TrendLine
    const [left, right] = trendLinePixels(wide, coords)!
    expect(left.x).toBe(0)
    expect(right.x).toBe(500)
    expect(left.y).toBeCloseTo(400 + 100 * 0.2)
    expect(right.y).toBeCloseTo(400 - 400 * 0.2)
    expect(trendLinePixels(toggleExtended(wide) as TrendLine, coords)).toEqual(trendPixels(trend, coords))
    expect((toggleExtended(wide) as TrendLine).points).toEqual(trend.points)
  })

  test('is grabbed by its body along the extension, and by its real ends', () => {
    const wide = toggleExtended(trend) as TrendLine
    expect(drawingAt([wide], 400, 400 - 300 * 0.2, coords, null)).toEqual({ drawing: wide, handle: 'body' })
    expect(drawingAt([wide], 100, 400, coords, null)?.handle).toBe('point1')
  })

  test('a vertical one stays as it is', () => {
    const vertical = toggleExtended(newTrendLine('v', { time: 1000, price: 760 }, { time: 1000, price: 762 })) as TrendLine
    expect(trendLinePixels(vertical, coords)).toEqual(trendPixels(vertical, coords))
  })
})

describe('setColor', () => {
  test('gives a line, trend line or rectangle a color, and takes it away', () => {
    const line = newHorizontalLine('a', 10)
    const red = setColor(line, 'red')
    expect(red).toEqual({ ...line, color: 'red' })
    expect(setColor(red, undefined)).toEqual(line)
    expect('color' in setColor(red, undefined)).toBe(false)
  })

  test('isStyleable is every drawing but a position', () => {
    expect(isStyleable(newHorizontalLine('a', 10))).toBe(true)
    expect(isStyleable({ id: 'p', kind: 'long', entry: 1, stop: 0, target: 2, start: 0, end: 1 })).toBe(false)
  })
})

describe('width, stroke, lock and duplicate', () => {
  const line = newHorizontalLine('a', 100)

  test('a width and a stroke are kept, their defaults are not', () => {
    const thick = setWidth(setStyle(line, 'dashed'), 3)
    expect(thick).toMatchObject({ width: 3, style: 'dashed' })
    expect(setWidth(thick, 1)).not.toHaveProperty('width')
    expect(setStyle(thick, 'solid')).not.toHaveProperty('style')
    expect(strokeOf(thick)).toEqual({ width: 3, dash: [18, 12] })
    expect(strokeOf(line)).toEqual({ width: 1, dash: [] })
  })

  test('locking toggles on lines and positions', () => {
    const locked = toggleLocked(line)
    expect(isLocked(locked)).toBe(true)
    expect(toggleLocked(locked)).toEqual(line)
    const position: Position = { id: 'p', kind: 'long', entry: 100, stop: 99, target: 102, start: 1000, end: 2000 }
    const lockedPosition = toggleLocked(position)
    expect(isLocked(lockedPosition)).toBe(true)
    expect(toggleLocked(lockedPosition)).toEqual(position)
    expect(duplicate(lockedPosition, 'q', 300)).toEqual({
      id: 'q', kind: 'long', entry: 100.3, stop: 99.3, target: 102.3, start: 1300, end: 2300,
    })
  })

  test('a copy has a new id, a little way off, and is unlocked', () => {
    const copy = duplicate(setColor(toggleLocked(line), 'red'), 'b', 300)
    expect(copy).toMatchObject({ id: 'b', kind: 'hline', color: 'red' })
    expect(copy).not.toHaveProperty('locked')
    expect((copy as typeof line).price).toBeGreaterThan(100)
    const trend = duplicate(newTrendLine('t', { time: 1000, price: 10 }, { time: 2000, price: 12 }), 'u', 300)
    expect((trend as TrendLine).points.map((p) => p.time)).toEqual([1300, 2300])
  })
})

describe('a position placed by a fill', () => {
  // Filled at 10:03:20 of a session from 10:00
  const fill: Position = { id: 'p', kind: 'long', entry: 100, stop: 99, target: 102, start: 36200, end: 42200, onCandle: true }
  const axis = (interval: number) => ({
    times: [36000, 36000 + interval, 36000 + 2 * interval],
    ends: [36000 + interval, 36000 + 2 * interval, 36000 + 3 * interval],
    interval,
    barSpacing: 10,
    xOf: (time: number) => ((time - 36000) / interval) * 10,
  })

  test('is drawn on the candle of its instant, whatever the interval', () => {
    expect(candleStart(fill.start, axis(60))).toBe(36180)
    expect(candleStart(fill.start, axis(300))).toBe(36000)
    expect(candleStart(36000 - 30, axis(60))).toBe(35940)
  })

  test('keeps its instant when only its prices are dragged', () => {
    const dragged = drag(fill, 'stop', { time: 36200, price: 99 }, { time: 36200, price: 98 }, axis(60))
    expect(dragged).toMatchObject({ start: 36200, stop: 98, onCandle: true })
  })

  test('is placed by hand once dragged to another time', () => {
    const dragged = drag(fill, 'entry', { time: 36180, price: 100 }, { time: 36120, price: 100 }, axis(60))
    expect(dragged).toMatchObject({ start: 36120 })
    expect(dragged).not.toHaveProperty('onCandle')
  })
})
