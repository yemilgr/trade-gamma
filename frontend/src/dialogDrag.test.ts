import { describe, expect, test } from 'vitest'
import { dragOffset, VISIBLE, type Offset, type Rect } from './dialogDrag.ts'

const VIEWPORT = { width: 1200, height: 800 }

// A dialog 340 px wide that opens at (430, 96), not moved yet
const OPENED: Rect = { left: 430, top: 96, width: 340 }
const NONE: Offset = { x: 0, y: 0 }

describe('dragOffset', () => {
  test('follows the pointer inside the window', () => {
    expect(dragOffset({ start: NONE, dx: 120, dy: 200, rect: OPENED, viewport: VIEWPORT })).toEqual({ x: 120, y: 200 })
    expect(dragOffset({ start: NONE, dx: -300, dy: -50, rect: OPENED, viewport: VIEWPORT })).toEqual({ x: -300, y: -50 })
  })

  test("keeps the top under the window's", () => {
    expect(dragOffset({ start: NONE, dx: 0, dy: -500, rect: OPENED, viewport: VIEWPORT }).y).toBe(-96)
  })

  test('keeps some of it above the bottom', () => {
    expect(dragOffset({ start: NONE, dx: 0, dy: 2000, rect: OPENED, viewport: VIEWPORT }).y).toBe(800 - VISIBLE - 96)
  })

  test('keeps some of it in the width, on either side', () => {
    // Its right edge VISIBLE px in from the left
    expect(dragOffset({ start: NONE, dx: -2000, dy: 0, rect: OPENED, viewport: VIEWPORT }).x).toBe(VISIBLE - 340 - 430)
    // Its left edge VISIBLE px in from the right
    expect(dragOffset({ start: NONE, dx: 2000, dy: 0, rect: OPENED, viewport: VIEWPORT }).x).toBe(1200 - VISIBLE - 430)
  })

  test('a second drag goes on from where the first left it', () => {
    const start = { x: 100, y: 50 }
    // Where the dialog is once moved by the first drag
    const rect = { ...OPENED, left: OPENED.left + 100, top: OPENED.top + 50 }
    expect(dragOffset({ start, dx: 20, dy: -10, rect, viewport: VIEWPORT })).toEqual({ x: 120, y: 40 })
    // The bounds are still the window's, not the first drag's
    expect(dragOffset({ start, dx: 0, dy: -500, rect, viewport: VIEWPORT }).y).toBe(-96)
  })
})
