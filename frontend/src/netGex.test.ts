import { describe, expect, it } from 'vitest'
import { formatNetGex, netGexRows, regimeOf } from './netGex.ts'

describe('formatNetGex', () => {
  it('abbreviates with a sign and a true minus', () => {
    expect(formatNetGex(2.1e9)).toBe('+$2.1B')
    expect(formatNetGex(-340e6)).toBe('−$340M')
    expect(formatNetGex(12_345)).toBe('+$12.3K')
    expect(formatNetGex(-950)).toBe('−$950')
    expect(formatNetGex(2e9)).toBe('+$2B')
    expect(formatNetGex(1.234e9)).toBe('+$1.23B')
    expect(formatNetGex(0)).toBe('$0')
  })
})

describe('regimeOf', () => {
  it('goes by the sign', () => {
    expect(regimeOf(1)).toBe('positive')
    expect(regimeOf(-1)).toBe('negative')
    expect(regimeOf(0)).toBe('flat')
  })
})

describe('netGexRows', () => {
  it('gives the total first and then each expiration by its DTE', () => {
    expect(
      netGexRows({ total: 1e9, by_expiration: [{ dte: 0, net: 3e9 }, { dte: 1, net: -2e9 }] }),
    ).toEqual([
      { label: 'Net GEX', value: '+$1B', regime: 'positive' },
      { label: '0DTE', value: '+$3B', regime: 'positive' },
      { label: '1DTE', value: '−$2B', regime: 'negative' },
    ])
  })
})
