import { describe, expect, test } from 'vitest'
import type { ProfileBar } from '../types.ts'
import { majorStrikes } from './gexProfilePrimitive.ts'

const bar = (strike: number, net: number): ProfileBar => ({ strike, net, call: 0, put: 0 })

describe('majorStrikes', () => {
  test('the largest positive net and the most negative one', () => {
    const bars = [bar(760, -5), bar(761, -9), bar(762, 2), bar(763, 8), bar(764, 3)]
    expect(majorStrikes(bars)).toEqual({ positive: 763, negative: 761 })
  })

  test('none for a sign no bar has', () => {
    expect(majorStrikes([bar(760, 4), bar(761, 6)])).toEqual({ positive: 761, negative: null })
    expect(majorStrikes([bar(760, -4)])).toEqual({ positive: null, negative: 760 })
  })

  test('no net is neither sign', () => {
    expect(majorStrikes([bar(760, 0), bar(761, 0)])).toEqual({ positive: null, negative: null })
  })

  test('of a tie, the first, as the backend picks it', () => {
    expect(majorStrikes([bar(760, 5), bar(761, 5), bar(762, -3), bar(763, -3)])).toEqual({
      positive: 760,
      negative: 762,
    })
  })

  test('no bars, no majors', () => {
    expect(majorStrikes([])).toEqual({ positive: null, negative: null })
  })
})
