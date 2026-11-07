import { describe, expect, test } from 'vitest'
import { DEFAULT_RVOL_MODE, rvolModeOf } from './rvolMode.ts'

describe('rvolModeOf', () => {
  test('reads the three modes', () => {
    expect(rvolModeOf('volume')).toBe('volume')
    expect(rvolModeOf('candles')).toBe('candles')
    expect(rvolModeOf('histogram')).toBe('histogram')
  })

  test('is the default for anything else', () => {
    for (const value of [undefined, null, 3, 'toString', 'bars', {}]) {
      expect(rvolModeOf(value)).toBe(DEFAULT_RVOL_MODE)
    }
  })
})
