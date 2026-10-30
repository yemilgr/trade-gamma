import { describe, expect, test } from 'vitest'
import { drag, drawingAt, newHorizontalLine, type DrawingCoords } from './drawings.ts'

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
    const moved = drag(line, 'body', { time: null, price: 763.6 }, { time: null, price: 765.1234 })
    expect(moved).toEqual({ id: 'a', kind: 'hline', price: 765.05 })
  })

  test('leaves the line it was given as it was', () => {
    drag(line, 'body', { time: null, price: 763.53 }, { time: null, price: 700 })
    expect(line.price).toBe(763.53)
  })
})

describe('the drawing under the pointer', () => {
  // 10 px a dollar, 800 at the top; the candles 600 px wide
  const coords: DrawingCoords = { priceY: (price) => (800 - price) * 10, reach: 600 }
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
})
