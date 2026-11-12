import { describe, expect, test } from 'vitest'
import { greekRows, hasGreeks } from './contractGreeks.ts'

const greeks = { delta: 0.4523, gamma: 0.01234, theta: -0.087, vega: null, iv: 0.1843 }

describe('greekRows', () => {
  test('formats each greek, IV as a percent and a missing one as a dash', () => {
    expect(greekRows(greeks).map((r) => `${r.symbol} ${r.text}`)).toEqual([
      'Δ 0.452',
      'Γ 0.0123',
      'Θ -0.087',
      'ν —',
      'σ 18.4%',
    ])
  })
})

describe('greekRows hints', () => {
  test('explains each greek', () => {
    const rows = greekRows(greeks)
    expect(rows.every((r) => r.hint.length > 0)).toBe(true)
    expect(rows[0].hint).toMatch(/underlying/)
  })
})

describe('hasGreeks', () => {
  test('is false with none or all null', () => {
    expect(hasGreeks(null)).toBe(false)
    expect(hasGreeks({ delta: null, gamma: null, theta: null, vega: null, iv: null })).toBe(false)
    expect(hasGreeks(greeks)).toBe(true)
  })
})
