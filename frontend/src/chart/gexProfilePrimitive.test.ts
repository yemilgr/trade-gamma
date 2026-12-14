import { describe, expect, test } from 'vitest'
import type { ProfileBar } from '../types.ts'
import { majorStrikes, segmentLengths } from './gexProfilePrimitive.ts'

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

describe('segmentLengths', () => {
  const bars = (...nets: number[]) => nets.map((net, i) => bar(760 + i, net))

  test('a metric alone is relative to its largest net, whatever its sign', () => {
    expect(segmentLengths([bars(50, -200, 100)], 100)).toEqual(
      new Map([
        [760, [25]],
        [761, [100]],
        [762, [50]],
      ]),
    )
  })

  test('each metric on its own scale, the longest bar filling the reach', () => {
    // Shares of their own maximum: 1 and 0.5 of VOL, 0.5 and 1 of OI
    expect(segmentLengths([bars(200, 100), bars(4, 8)], 150)).toEqual(
      new Map([
        [760, [100, 50]],
        [761, [50, 100]],
      ]),
    )
    // Here the longest is 1.5 of 2, and it still fills it
    expect(segmentLengths([bars(200, 100), bars(8, 2)], 80)).toEqual(
      new Map([
        [760, [40, 40]],
        [761, [20, 10]],
      ]),
    )
  })

  test('opposite signs do not cancel out', () => {
    expect(segmentLengths([bars(200, -100), bars(-8, 2)], 80)).toEqual(
      new Map([
        [760, [40, 40]],
        [761, [20, 10]],
      ]),
    )
  })

  test('a metric with no net adds no segment to any bar', () => {
    expect(segmentLengths([bars(200, 100), bars(0, 0)], 100)).toEqual(
      new Map([
        [760, [100, 0]],
        [761, [50, 0]],
      ]),
    )
  })

  test('a strike with no net in a metric has only the other segment, and none in both', () => {
    expect(segmentLengths([bars(200, 0, 0), bars(0, 8, 0)], 100)).toEqual(
      new Map([
        [760, [100, 0]],
        [761, [0, 100]],
      ]),
    )
  })

  // A tiny VOL segment takes its pixel from OI, which ends where the bar does;
  // a tiny OI one, after VOL, lengthens the bar by it
  test('a segment with a net is at least 1 px', () => {
    expect(segmentLengths([bars(1000, 1), bars(1, 1000)], 100)).toEqual(
      new Map([
        [760, [100, 1]],
        [761, [1, 99]],
      ]),
    )
  })

  test('nothing to draw with no net at all', () => {
    expect(segmentLengths([bars(0), bars(0)], 100)).toEqual(new Map())
    expect(segmentLengths([[], []], 100)).toEqual(new Map())
  })
})
