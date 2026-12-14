import { describe, expect, it } from 'vitest'
import { barAt, barRects, MAJOR_THICKNESS, money, placementKey, segmentLengths, THICKNESS } from './bars'
import type { Profile } from './protocol'

function profile(bars: Profile['metrics']['VOL']['bars'], positive: number | null, negative: number | null): Profile {
  const metric = { bars, majors: [{ dte: 0, positive, negative }], zero_gamma: null, net_gex: { total: 0 } }
  return {
    symbol: 'SPY',
    snapshot_id: 1,
    ts: '2026-12-11T20:00:00Z',
    session_date: '2026-12-11',
    spot: 705,
    expirations: [],
    metrics: { VOL: metric, OI: metric },
  }
}

// 1 pixel a dollar, 800 at the top
const y = (price: number) => 800 - price

describe('barRects', () => {
  const p = profile(
    [
      { strike: 700, net: -2e9, call: 0.5e9, put: -2.5e9 },
      { strike: 705, net: 0, call: 1e9, put: -1e9 },
      { strike: 710, net: 1e9, call: 1.2e9, put: -0.2e9 },
    ],
    710,
    700,
  )

  it("sizes each bar by its share of the largest, in a quarter of the pane's width", () => {
    const rects = barRects(p, 'VOL', y, 400, 600)
    expect(rects.map((rect) => [rect.strike, rect.y, rect.width])).toEqual([
      [700, 100, 100],
      [710, 90, 50],
    ])
  })

  it('colors by sign and metric, and thickens the majors', () => {
    const [negative, positive] = barRects(p, 'VOL', y, 400, 600)
    expect([negative.segments[0].color, positive.segments[0].color]).toEqual(['#e05561bf', '#3fb68bbf'])
    expect(negative.thickness).toBe(MAJOR_THICKNESS)
    expect(barRects(p, 'OI', y, 400, 600)[1].segments).toEqual([{ width: 50, color: '#4d84f0bf' }])
    const noMajors = profile(p.metrics.VOL.bars, null, null)
    expect(barRects(noMajors, 'VOL', y, 400, 600).every((rect) => rect.thickness === THICKNESS)).toBe(true)
  })

  it("takes the light theme's darker shades on a light chart", () => {
    const [negative, positive] = barRects(p, 'VOL', y, 400, 600, 'light')
    expect([negative.segments[0].color, positive.segments[0].color]).toEqual(['#d1343fcc', '#0b8a5ccc'])
  })

  it('tells net, calls and puts in the tooltip', () => {
    expect(barRects(p, 'VOL', y, 400, 600)[0].tooltip).toBe('700 · Net −2.00B · C 500.0M / P −2.50B')
  })

  it('leaves out the bars off the pane, or where the scale tells nothing', () => {
    expect(barRects(p, 'VOL', y, 400, 95).map((rect) => rect.strike)).toEqual([710])
    expect(barRects(p, 'VOL', () => null, 400, 600)).toEqual([])
  })

  it('draws nothing with no net anywhere', () => {
    expect(barRects(profile([{ strike: 700, net: 0, call: 0, put: 0 }], null, null), 'VOL', y, 400, 600)).toEqual([])
  })
})

const strikeOf = (strike: number, net: number) => ({ strike, net, call: 0, put: 0 })

describe('segmentLengths', () => {
  it('gives each metric a scale of its own, the longest bar reaching all the way', () => {
    const vol = [strikeOf(700, -2e9), strikeOf(705, 1e9)]
    const oi = [strikeOf(700, 10), strikeOf(705, -5)]
    expect([...segmentLengths([vol, oi], 100)]).toEqual([
      [700, [50, 50]],
      [705, [25, 25]],
    ])
  })

  it('has no segment for a strike with no net in a metric, and no bar with none in either', () => {
    const vol = [strikeOf(700, 1), strikeOf(705, 0), strikeOf(710, 0)]
    const oi = [strikeOf(700, 0), strikeOf(705, 4), strikeOf(710, 0)]
    expect([...segmentLengths([vol, oi], 100)]).toEqual([
      [700, [100, 0]],
      [705, [0, 100]],
    ])
  })

  it('leaves a metric with no net anywhere out of every bar', () => {
    expect([...segmentLengths([[strikeOf(700, 0)], [strikeOf(700, 2)]], 100)]).toEqual([[700, [0, 100]]])
  })

  it('draws a segment with a net at least 1 long', () => {
    const vol = [strikeOf(700, 1000), strikeOf(705, 1)]
    expect(segmentLengths([vol], 100).get(705)).toEqual([1])
  })
})

describe('composite barRects', () => {
  const p = profile([strikeOf(700, -2e9), strikeOf(710, 1e9)], 710, 700)
  p.metrics.OI = {
    ...p.metrics.VOL,
    bars: [strikeOf(700, 4e6), strikeOf(710, 0)],
    majors: [{ dte: 0, positive: 700, negative: null }],
  }

  it("has VOL on the edge and OI beyond, each with its sign's color", () => {
    const [low, high] = barRects(p, 'VOL', y, 400, 600, 'dark', true)
    expect(low.segments).toEqual([
      { width: 50, color: '#e05561bf' },
      { width: 50, color: '#4d84f0bf' },
    ])
    expect(low.width).toBe(100)
    expect(high.segments).toEqual([{ width: 25, color: '#3fb68bbf' }])
  })

  it("keeps both metrics' majors thick, and tells both in the tooltip", () => {
    const [low] = barRects(p, 'OI', y, 400, 600, 'dark', true)
    expect(low.thickness).toBe(MAJOR_THICKNESS)
    expect(low.segments[0].color).toBe('#e05561bf')
    expect(barRects(p, 'OI', y, 400, 600, 'dark', true)[1].thickness).toBe(MAJOR_THICKNESS)
    expect(low.tooltip).toBe('700\nVOL · Net −2.00B · C 0.0K / P 0.0K\nOI · Net 4.0M · C 0.0K / P 0.0K')
  })
})

describe('barAt', () => {
  const rects = barRects(
    profile(
      [
        { strike: 700, net: -2e9, call: 0, put: -2e9 },
        { strike: 703, net: 1e9, call: 1e9, put: 0 },
      ],
      null,
      null,
    ),
    'VOL',
    y,
    400,
    600,
  )

  it('finds the bar under the pointer', () => {
    expect(barAt(rects, 390, 100, 400)?.strike).toBe(700)
    expect(barAt(rects, 360, 97, 400)?.strike).toBe(703)
  })

  it('finds none left of a bar or between them', () => {
    expect(barAt(rects, 340, 95, 400)).toBeNull()
    expect(barAt(rects, 390, 110, 400)).toBeNull()
  })
})

describe('placementKey', () => {
  const p = profile(
    [
      { strike: 700, net: -2e9, call: 0, put: -2e9 },
      { strike: 705, net: 0, call: 0, put: 0 },
      { strike: 710, net: 1e9, call: 1e9, put: 0 },
    ],
    null,
    null,
  )

  it('stays the same while the strikes stay where they are', () => {
    expect(placementKey(p, 'VOL', y, 400, 600)).toBe(placementKey(p, 'VOL', (price) => 800 - price, 400, 600))
  })

  it('changes when the strikes move, though the range shown might not have yet', () => {
    // The range already new, the heights a frame behind: the next frame's heights must redraw
    const before = placementKey(p, 'VOL', y, 400, 600)
    expect(placementKey(p, 'VOL', (price) => y(price) + 33, 400, 600)).not.toBe(before)
    expect(placementKey(p, 'VOL', (price) => 2 * y(price), 400, 600)).not.toBe(before)
  })

  it('changes with the pane', () => {
    expect(placementKey(p, 'VOL', y, 500, 600)).not.toBe(placementKey(p, 'VOL', y, 400, 600))
    expect(placementKey(p, 'VOL', y, 400, 700)).not.toBe(placementKey(p, 'VOL', y, 400, 600))
  })

  it('is null with no bars, or where the scale tells nothing', () => {
    expect(placementKey(profile([], null, null), 'VOL', y, 400, 600)).toBeNull()
    expect(placementKey(p, 'VOL', () => null, 400, 600)).toBeNull()
    expect(placementKey(p, 'VOL', () => Number.NaN, 400, 600)).toBeNull()
  })
})

describe('money', () => {
  it('writes billions, millions and thousands', () => {
    expect([money(1.234e9), money(-45.6e6), money(812e3)]).toEqual(['1.23B', '−45.6M', '812.0K'])
  })
})
