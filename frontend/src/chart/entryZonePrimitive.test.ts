import { expect, test } from 'vitest'
import { fadeEnd, REACH } from './entryZonePrimitive.ts'

test('the shade goes towards the profit: up for a long, down for a short', () => {
  expect(fadeEnd(200, true)).toBe(200 - REACH)
  expect(fadeEnd(200, false)).toBe(200 + REACH)
})
