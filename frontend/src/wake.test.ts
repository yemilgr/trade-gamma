import { describe, expect, it } from 'vitest'
import { slept, WAKE_AFTER_MS } from './wake.ts'

describe('slept', () => {
  it('is a page unseen for longer than the limit', () => {
    expect(slept(1000, 1000 + WAKE_AFTER_MS + 1)).toBe(true)
  })
  it('is not one seen a moment ago, nor one never seen', () => {
    expect(slept(1000, 6000)).toBe(false)
    expect(slept(0, 10_000_000)).toBe(false)
  })
})
