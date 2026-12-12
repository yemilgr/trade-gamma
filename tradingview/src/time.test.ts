import { describe, expect, it } from 'vitest'
import { formatEt } from './time'

describe('formatEt', () => {
  const now = new Date('2026-12-11T20:00:00Z') // 15:00 ET

  it('writes only the time of an instant of today', () => {
    expect(formatEt('2026-12-11T20:44:12Z', now)).toBe('15:44:12 ET')
  })

  it('writes the day of an earlier one, by New York\'s date', () => {
    expect(formatEt('2026-12-10T21:00:00Z', now)).toBe('Dec 10, 16:00:00 ET')
    // 00:30 UTC of the 11th is still the 10th in New York
    expect(formatEt('2026-12-11T00:30:00Z', now)).toBe('Dec 10, 19:30:00 ET')
  })
})
