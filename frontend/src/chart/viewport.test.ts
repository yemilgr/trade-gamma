import { describe, expect, it } from 'vitest'
import { containerResized } from './viewport'

describe('containerResized', () => {
  it('is true before the view was ever fitted', () => {
    expect(containerResized(null, { width: 800, height: 400 })).toBe(true)
  })

  it('is false for the same size', () => {
    expect(containerResized({ width: 800, height: 400 }, { width: 800, height: 400 })).toBe(false)
  })

  it('is true when either side changes', () => {
    expect(containerResized({ width: 800, height: 400 }, { width: 790, height: 400 })).toBe(true)
    expect(containerResized({ width: 800, height: 400 }, { width: 800, height: 380 })).toBe(true)
  })
})
