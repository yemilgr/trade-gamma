import { describe, expect, it } from 'vitest'
import { asleep, slept, WAKE_AFTER_MS } from './wake.ts'

describe('slept', () => {
  it('is a page unseen for longer than the limit', () => {
    expect(slept(1000, 1000 + WAKE_AFTER_MS + 1)).toBe(true)
  })
  it('is not one seen a moment ago, nor one never seen', () => {
    expect(slept(1000, 6000)).toBe(false)
    expect(slept(0, 10_000_000)).toBe(false)
  })
})

describe('asleep: whether the machine slept between two ticks', () => {
  it('is a visible page whose timer did not run', () => {
    expect(asleep({ at: 1000, hidden: false }, 1000 + 31_000)).toBe(true)
    expect(asleep({ at: 1000, hidden: false }, 1000 + 5000)).toBe(false)
  })
  it('is not a hidden page, whose timer is held back to a minute or so', () => {
    expect(asleep({ at: 1000, hidden: true }, 1000 + 61_000)).toBe(false)
    expect(asleep({ at: 1000, hidden: true }, 1000 + 10 * 60_000)).toBe(true)
  })
})
