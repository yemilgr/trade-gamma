import { describe, expect, test } from 'vitest'
import { fillColor, lineColor, paletteHex } from './drawingPalette.ts'

describe('drawingPalette', () => {
  test('a palette id is its hex; none or an unknown id is the theme color', () => {
    expect(paletteHex('red')).toBe('#ef4444')
    expect(lineColor('red', 'x')).toBe('#ef4444')
    expect(lineColor(undefined, 'x')).toBe('x')
    expect(lineColor('nope', 'x')).toBe('x')
  })

  test('a fill is the color translucent, or the theme fill', () => {
    expect(fillColor('red', 'x')).toBe('rgba(239, 68, 68, 0.1)')
    expect(fillColor(undefined, 'x')).toBe('x')
  })
})
