import { describe, expect, test } from 'vitest'
import { bandSpans } from './premarketPrimitive.ts'

// A candle every 10 px, at time 100 + 5 * index
const xOf = (time: number) => (time - 100) * 2

describe('bandSpans', () => {
  test('covers from half a bar before the first candle to half a bar after the last', () => {
    expect(bandSpans([{ from: 110, to: 130 }], xOf, 10, 500)).toEqual([{ x0: 15, x1: 65 }])
  })

  test('is one span for each band', () => {
    const spans = bandSpans(
      [
        { from: 100, to: 110 },
        { from: 200, to: 210 },
      ],
      xOf,
      10,
      500,
    )
    expect(spans).toEqual([
      { x0: 0, x1: 25 },
      { x0: 195, x1: 225 },
    ])
  })

  test('is cut at the pane: a band half out of it, and none out of it', () => {
    expect(bandSpans([{ from: 190, to: 230 }], xOf, 10, 200)).toEqual([{ x0: 175, x1: 200 }])
    expect(bandSpans([{ from: 400, to: 410 }], xOf, 10, 200)).toEqual([])
    expect(bandSpans([{ from: 0, to: 10 }], xOf, 10, 200)).toEqual([])
  })

  test('skips a band whose candles the chart has no x for', () => {
    expect(bandSpans([{ from: 100, to: 110 }], () => null, 10, 200)).toEqual([])
  })

  test('is none without bands', () => {
    expect(bandSpans([], xOf, 10, 200)).toEqual([])
  })
})
