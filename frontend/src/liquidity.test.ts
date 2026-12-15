import { describe, expect, test } from 'vitest'
import {
  bubbleKind,
  bubbleRadius,
  bubbleThreshold,
  bubbleTooltip,
  heatColor,
  heatmap,
  sampleSeconds,
  mergeGroups,
  mergeSamples,
  timeX,
  visibleBubbles,
  volumeTooltip,
  walls,
  wallSize,
  type Group,
  type HeatView,
  type Sample,
  type TimeAxis,
} from './liquidity.ts'

function group(volume: number, extra: Partial<Group> = {}): Group {
  return { time: 0, side: 'buy', venue: 'exchange', price: 100, volume, prints: 1, ...extra }
}

// Groups of these volumes
function groups(volumes: number[]): Group[] {
  return volumes.map((volume) => group(volume))
}

// 1, 2, … n
function upTo(n: number): number[] {
  return Array.from({ length: n }, (_, i) => i + 1)
}

describe('bubbleThreshold', () => {
  test('is none with fewer than 200 groups', () => {
    expect(bubbleThreshold(groups(upTo(199)))).toBeNull()
    expect(bubbleThreshold([])).toBeNull()
  })

  test('is the 99th percentile of the volumes, interpolated', () => {
    // Of 1 … 200, the 99th percentile is at 0.99 × 199 = 197.01 from the first: 198.01
    expect(bubbleThreshold(groups(upTo(200)))).toBeCloseTo(198.01)
  })

  test('does not depend on the order of the groups', () => {
    expect(bubbleThreshold(groups(upTo(200).reverse()))).toBeCloseTo(198.01)
  })

  test('counts the groups off exchange too', () => {
    const all = [...groups(upTo(199)), group(1000, { venue: 'off', side: null })]
    // 1 … 199 and 1000: 197.01 from the first, between 198 and 199
    expect(bubbleThreshold(all)).toBeCloseTo(198.01)
  })

  test('rises as larger groups arrive', () => {
    const before = bubbleThreshold(groups(upTo(200)))!
    const after = bubbleThreshold(groups([...upTo(200), ...Array(20).fill(5000)]))!
    expect(after).toBeGreaterThan(before)
  })

  test('is the percentile given', () => {
    // Of 1 … 200, the 95th percentile is at 0.95 × 199 = 189.05 from the first: 190.05
    expect(bubbleThreshold(groups(upTo(200)), 0.95)).toBeCloseTo(190.05)
  })
})

describe('bubbleKind', () => {
  test('is the side on exchange, off off it or with no side', () => {
    expect(bubbleKind(group(1, { side: 'sell' }))).toBe('sell')
    expect(bubbleKind(group(1, { side: 'mid' }))).toBe('mid')
    expect(bubbleKind(group(1, { side: 'buy', venue: 'off' }))).toBe('off')
    expect(bubbleKind(group(1, { side: null }))).toBe('off')
  })
})

describe('visibleBubbles', () => {
  const ALL = { buy: true, sell: true, mid: true, off: true }
  // 1 … 200, the even ones sells: over p99 (198.01) are 199 (a buy) and 200 (a sell)
  const session = upTo(200).map((volume) => group(volume, { side: volume % 2 ? 'buy' : 'sell' }))

  test('are the groups at or over the threshold, the large ones first', () => {
    const { groups: shown, maxVolume } = visibleBubbles(session, { percentile: 0.99, kinds: ALL })
    expect(shown.map((group) => group.volume)).toEqual([200, 199])
    expect(maxVolume).toBe(200)
  })

  test('a lower percentile shows more', () => {
    const { groups: shown } = visibleBubbles(session, { percentile: 0.95, kinds: ALL })
    expect(shown.map((group) => group.volume)).toEqual([200, 199, 198, 197, 196, 195, 194, 193, 192, 191])
  })

  test('a kind turned off moves neither the threshold nor the sizes', () => {
    const kinds = { ...ALL, sell: false }
    const { groups: shown, maxVolume } = visibleBubbles(session, { percentile: 0.99, kinds })
    expect(shown.map((group) => group.volume)).toEqual([199])
    expect(maxVolume).toBe(200)
  })

  test('none with fewer than 200 groups', () => {
    expect(visibleBubbles(groups(upTo(199)), { percentile: 0.99, kinds: ALL }).groups).toEqual([])
  })
})

describe('bubbleRadius', () => {
  test('is 24 px for the largest group', () => {
    expect(bubbleRadius(5000, 5000)).toBe(24)
  })

  test('is never under 3 px', () => {
    expect(bubbleRadius(1, 1_000_000)).toBe(3)
  })

  test('doubles with 4 times the volume', () => {
    expect(bubbleRadius(4000, 10_000) / bubbleRadius(1000, 10_000)).toBeCloseTo(2)
  })
})

describe('timeX', () => {
  // Candles of 5 minutes at x = 100, 110 and 120, 10 px apart
  const axis: TimeAxis = {
    times: [1000, 1300, 1600],
    ends: [1300, 1600, 1900],
    interval: 300,
    barSpacing: 10,
    xOf: (time) => 100 + ((time - 1000) / 300) * 10,
  }

  test('is the candles x at its start', () => {
    expect(timeX(1300, axis)).toBe(110)
  })

  test('is halfway between its candle and the next in the middle of it', () => {
    expect(timeX(1450, axis)).toBeCloseTo(115)
  })

  test('falls in the candle in progress when there is none yet', () => {
    // The last candle started at 1600 and ends at 1900: this is past it
    const x = timeX(1950, axis)!
    expect(x).toBeGreaterThanOrEqual(120)
    expect(x).toBeLessThanOrEqual(130)
  })

  test('puts an instant in a gap between candles at the end of the one before', () => {
    // Candles at 1000 and 1300, then a gap: the next starts at 2000 (x = 130)
    const gapped: TimeAxis = {
      ...axis,
      times: [1000, 1300, 2000],
      ends: [1300, 1600, 2300],
      xOf: (time) => ({ 1000: 100, 1300: 110, 2000: 120 })[time] ?? null,
    }
    expect(timeX(1700, gapped)).toBe(120)
    expect(timeX(1600, gapped)).toBe(120)
  })

  test('goes by how long its candle lasts, which the first of a session may do less than its interval', () => {
    // 1h candles: 9:30 to 10:00 and 10:00 to 11:00
    const hours: TimeAxis = {
      times: [34_200, 36_000],
      ends: [36_000, 39_600],
      interval: 3600,
      barSpacing: 10,
      xOf: (time) => ({ 34200: 100, 36000: 110 })[time] ?? null,
    }
    expect(timeX(35_100, hours)).toBe(105)
    expect(timeX(35_999, hours)).toBeCloseTo(110, 1)
    expect(timeX(37_800, hours)).toBe(115)
  })

  test('is none before the first candle', () => {
    expect(timeX(900, axis)).toBeNull()
  })

  test('is none without candles', () => {
    expect(timeX(1000, { ...axis, times: [] })).toBeNull()
  })
})

describe('bubbleTooltip', () => {
  test('says when, which side, how much and at what price', () => {
    // 10:42:17 ET on 22 Oct 2026
    const time = Date.parse('2026-10-22T14:42:17Z') / 1000
    const lines = bubbleTooltip(group(12400, { time, price: 763.53, prints: 37 }))
    expect(lines).toEqual([
      '10:42:17 ET · buy',
      '12,400 shares at 763.53',
      '$9.47M · 37 trades',
    ])
  })

  test('names each side, and off exchange', () => {
    expect(bubbleTooltip(group(1, { side: 'sell' }))[0]).toMatch(/· sell$/)
    expect(bubbleTooltip(group(1, { side: 'mid' }))[0]).toMatch(/· between bid and ask$/)
    expect(bubbleTooltip(group(1, { side: null, venue: 'off' }))[0]).toMatch(/· off exchange$/)
  })

  test('says one trade in the singular', () => {
    expect(bubbleTooltip(group(1000, { prints: 1 }))[2]).toMatch(/· 1 trade$/)
  })
})

// 10 px a second from t = 1000, and 8 px a dollar from 100 up (y grows down),
// over an area of 400 x 200 px: 4 dollars are 32 px, so a quarter is a cell
const view: HeatView = {
  xOf: (time) => (time - 1000) * 10,
  yOf: (price) => 200 - (price - 100) * 8,
  area: { left: 0, top: 0, right: 400, bottom: 200 },
  sampleSeconds: 2,
}

// The cell row a price (a multiple of a quarter) is in
function rowOf(price: number): number {
  return 200 - (price - 100) * 8
}

function sample(time: number, bids: [number, number][], asks: [number, number][] = []): Sample {
  return { time, bids, asks }
}

// Sizes 1 to 51, a quarter apart from 101, each a cell of its own
function ladder(): [number, number][] {
  return Array.from({ length: 51 }, (_, i): [number, number] => [101 + i / 4, i + 1])
}

describe('heatmap', () => {
  test('a cell is 2 px high and a sample wide', () => {
    const [cell] = heatmap([sample(1010, [[105, 100]])], view)
    expect(cell).toMatchObject({ x: 100, y: 160, w: 20, h: 2 })
  })

  test('a cell is never narrower than 2 px', () => {
    const narrow = { ...view, xOf: (time: number) => (time - 1000) / 10 }
    const [cell] = heatmap([sample(1010, [[105, 100]])], narrow)
    expect(cell.w).toBe(2)
  })

  test('the value of a cell is the sum of the levels, bids and asks, of its row', () => {
    // 105 and 104.9 are in the same row; 105.5 and 110 in others
    const cells = heatmap(
      [sample(1010, [[105, 100], [104.9, 50]], [[105.5, 200], [110, 1000]])],
      view,
    )
    expect(cells).toHaveLength(3)
    const summed = cells.find((cell) => cell.y === rowOf(105))!
    const alone = cells.find((cell) => cell.y === rowOf(105.5))!
    expect(summed.intensity / alone.intensity).toBeCloseTo(150 / 200)
  })

  test('the value of a column is the mean of its samples, a row with no level counting as 0', () => {
    // 1010 and 1011 fall in the same 20 px column; the second has no level at 105
    const cells = heatmap(
      [
        sample(1010, [[105, 300]], [[106, 200], [110, 800]]),
        sample(1011, [[104, 200]], [[106, 200], [110, 800]]),
      ],
      view,
    )
    const at = (price: number) => cells.find((cell) => cell.y === rowOf(price))!
    // The rows of 105, 104 and 106 are worth 150, 100 and 200
    expect(at(106).intensity / at(105).intensity).toBeCloseTo(200 / 150)
    expect(at(105).intensity / at(104).intensity).toBeCloseTo(150 / 100)
  })

  test('samples of different columns are cells of their own', () => {
    const cells = heatmap([sample(1010, [[105, 100]]), sample(1012, [[105, 100]])], view)
    expect(cells.map((cell) => cell.x)).toEqual([100, 120])
  })

  test('the scale is the 98th percentile of the cells on screen, capped at 1', () => {
    // 51 rows of 1 to 51 shares: the p98 is 50
    const cells = heatmap([sample(1010, ladder())], view)
    const sized = (size: number) => cells.find((cell) => cell.y === rowOf(101 + (size - 1) / 4))!
    expect(sized(51).intensity).toBe(1)
    expect(sized(50).intensity).toBe(1)
    expect(sized(25).intensity).toBeCloseTo(0.5)
  })

  test('a cell under 0.1 of the scale is not painted', () => {
    const cells = heatmap([sample(1010, ladder())], view)
    // Sizes 1 to 4 are under 5 / 50: 47 are left
    expect(cells).toHaveLength(47)
    expect(Math.min(...cells.map((cell) => cell.intensity))).toBeCloseTo(0.1)
  })

  test('a cell under the intensity given is not painted', () => {
    const cells = heatmap([sample(1010, ladder())], view, 0.5)
    // Sizes 25 to 51 are at or over 25 / 50
    expect(cells).toHaveLength(27)
  })

  test('the scale is of what is on screen: what is outside the area is left out of it', () => {
    const cells = heatmap([sample(1010, [[105, 100]]), sample(1010, [[130, 5000]])], view)
    expect(cells).toHaveLength(1)
    expect(cells[0].intensity).toBe(1)
  })

  test('there is nothing outside the candles area', () => {
    const cells = heatmap(
      [
        sample(900, [[105, 100]]), // before it
        sample(1100, [[105, 100]]), // after it
        sample(1010, [[99, 100], [105, 100], [130, 100]]), // below it, in it, above it
      ],
      view,
    )
    expect(cells).toHaveLength(1)
    for (const cell of cells) {
      expect(cell.x).toBeGreaterThanOrEqual(view.area.left)
      expect(cell.x + cell.w).toBeLessThanOrEqual(view.area.right)
      expect(cell.y).toBeGreaterThanOrEqual(view.area.top)
      expect(cell.y + cell.h).toBeLessThanOrEqual(view.area.bottom)
    }
  })

  test('a sample the chart has no x for gives none', () => {
    expect(heatmap([sample(1010, [[105, 100]])], { ...view, xOf: () => null })).toEqual([])
  })

  test('no samples, no cells', () => {
    expect(heatmap([], view)).toEqual([])
  })
})

describe('sampleSeconds', () => {
  test('is the usual gap between samples, not the holes IB left', () => {
    const at = (...times: number[]) => times.map((time) => sample(time, []))
    expect(sampleSeconds(at(0, 2, 4, 6, 120, 122, 124))).toBe(2)
    expect(sampleSeconds(at(0, 5, 10))).toBe(5)
  })

  test('is 2 with fewer than two samples', () => {
    expect(sampleSeconds([])).toBe(2)
    expect(sampleSeconds([sample(0, [])])).toBe(2)
  })
})

describe('heatColor', () => {
  const ramp = [
    [0, 0, 0, 0],
    [100, 0, 0, 0.5],
    [100, 100, 0, 0.75],
    [200, 200, 200, 1],
  ]

  test('starts at the first stop of the ramp it is given', () => {
    expect(heatColor(0, ramp)).toBe('rgba(0, 0, 0, 0)')
  })

  test('goes through its stops', () => {
    expect(heatColor(1 / 3, ramp)).toBe('rgba(100, 0, 0, 0.5)')
    expect(heatColor(2 / 3, ramp)).toBe('rgba(100, 100, 0, 0.75)')
  })

  test('ends at its last stop', () => {
    expect(heatColor(1, ramp)).toBe('rgba(200, 200, 200, 1)')
  })

  test('is between its stops in between, and clamps', () => {
    expect(heatColor(1 / 6, ramp)).toBe('rgba(50, 0, 0, 0.25)')
    expect(heatColor(-1, ramp)).toBe(heatColor(0, ramp))
    expect(heatColor(5, ramp)).toBe(heatColor(1, ramp))
  })
})

describe('mergeGroups', () => {
  test('keeps what was recorded and adds the live groups it lacks', () => {
    const recorded = [group(1, { time: 10 }), group(2, { time: 11 })]
    const live = [group(3, { time: 12 })]
    expect(mergeGroups(recorded, live)).toEqual([...recorded, ...live])
  })

  test('a live group with the same time, side and venue as a recorded one is the same', () => {
    const recorded = [group(1, { time: 10 }), group(2, { time: 10, side: 'sell' })]
    const live = [group(1, { time: 10 }), group(2, { time: 10, venue: 'off', side: null })]
    expect(mergeGroups(recorded, live)).toEqual([...recorded, live[1]])
  })

  test('live groups repeated among themselves count once', () => {
    const live = [group(1, { time: 10 }), group(1, { time: 10 })]
    expect(mergeGroups([], live)).toEqual([live[0]])
  })

  test('returns what was recorded itself when there is nothing live', () => {
    const recorded = [group(1)]
    expect(mergeGroups(recorded, [])).toBe(recorded)
  })
})

describe('mergeSamples', () => {
  const at = (time: number) => sample(time, [[100, time]])

  test('keeps what was recorded and adds the live samples it lacks, in time order', () => {
    expect(mergeSamples([at(10), at(12)], [at(14)])).toEqual([at(10), at(12), at(14)])
  })

  test('a live sample of the same time as a recorded one is the same', () => {
    expect(mergeSamples([at(10), at(12)], [at(12), at(14)])).toEqual([at(10), at(12), at(14)])
  })

  test('live samples repeated among themselves count once', () => {
    expect(mergeSamples([], [at(10), at(10)])).toEqual([at(10)])
  })

  test('a live sample older than the last recorded one falls in its place', () => {
    expect(mergeSamples([at(10), at(14)], [at(12)])).toEqual([at(10), at(12), at(14)])
  })

  test('returns what was recorded itself when there is nothing live', () => {
    const recorded = [at(10)]
    expect(mergeSamples(recorded, [])).toBe(recorded)
  })
})

// Samples every 2 s from 0, each with the levels given for it (bids), and 99
// more of 100 shares at prices of their own, gone by the next sample: points
// that are no wall, and make the scale (the 98th percentile) 100
function book(...levels: [number, number][][]): Sample[] {
  return levels.map((bids, i) => ({
    time: i * 2,
    bids: [...bids, ...Array.from({ length: 99 }, (_, j): [number, number] => [1000 + i * 100 + j, 100])],
    asks: [],
  }))
}

// The same levels in n samples in a row
function held(n: number, levels: [number, number][]): [number, number][][] {
  return Array.from({ length: n }, () => levels)
}

const MINUTE = { floor: 0.6, minSeconds: 60 }

describe('walls', () => {
  test('are worked out once for the same samples and options', () => {
    const samples = book(...held(31, [[50, 80]]))
    const first = walls(samples, MINUTE)
    expect(walls(samples, { ...MINUTE })).toBe(first)
    expect(walls(samples, { floor: 0.6, minSeconds: 30 })).not.toBe(first)
  })

  test('a price with size held for the minimum is a wall, to the end of its last sample', () => {
    // 80 shares at 50 from 0 to 60 s
    expect(walls(book(...held(31, [[50, 80]])), MINUTE)).toEqual([
      { price: 50, start: 0, end: 62, intensity: 0.8, size: 80, alive: true },
    ])
  })

  test('a price held for less than the minimum is no wall', () => {
    // 0 to 58 s
    expect(walls(book(...held(30, [[50, 80]])), MINUTE)).toEqual([])
    expect(walls(book(...held(30, [[50, 80]])), { floor: 0.6, minSeconds: 30 })).toHaveLength(1)
  })

  test('a gap of up to 20 s goes on with the wall, a longer one splits it', () => {
    // Held 0–60 s, gone 62–80 s (20 s from 60 to 80), back 80–140 s
    const bridged = book(...held(31, [[50, 80]]), ...held(9, []), ...held(31, [[50, 80]]))
    expect(walls(bridged, MINUTE)).toMatchObject([{ start: 0, end: 142 }])
    // Gone 62–82 s: 22 s from 60 to 82
    const split = book(...held(31, [[50, 80]]), ...held(10, []), ...held(31, [[50, 80]]))
    expect(walls(split, MINUTE)).toMatchObject([
      { start: 0, end: 62 },
      { start: 82, end: 144 },
    ])
  })

  test('a size under floor times the 98th percentile of every size is not held', () => {
    // 59 shares are under 0.6 of 100; 60 are not
    expect(walls(book(...held(31, [[50, 59]])), MINUTE)).toEqual([])
    expect(walls(book(...held(31, [[50, 60]])), MINUTE)).toHaveLength(1)
    expect(walls(book(...held(31, [[50, 30]])), { floor: 0.3, minSeconds: 60 })).toHaveLength(1)
  })

  test('the scale is the 98th percentile of every size, not the largest', () => {
    // 2 % of the sizes are 1000 at prices of their own: the 98th percentile is
    // still 100, so 60 shares are held at 0.6, and 0.6 of the largest would not be
    const samples = book(...held(31, [[50, 60]])).map((sample, i) => ({
      ...sample,
      asks: [[2000 + i, 1000]] as [number, number][],
    }))
    expect(walls(samples, MINUTE)).toMatchObject([{ price: 50, intensity: 0.6 }])
  })

  test('the levels of a price, bids and asks, are summed', () => {
    // 30 + 40 at 50 on one side and 20 on the other, as several exchanges give
    const samples = book(...held(31, [[50, 30], [50, 40]])).map((sample) => ({
      ...sample,
      asks: [[50, 20]] as [number, number][],
    }))
    expect(walls(samples, MINUTE)).toMatchObject([{ price: 50, intensity: 0.9 }])
  })

  test('its intensity is its mean size over the scale, at most 1, and its size the last', () => {
    const rising = book(...held(16, [[50, 60]]), ...held(15, [[50, 100]]))
    const [wall] = walls(rising, MINUTE)
    expect(wall.intensity).toBeCloseTo((16 * 60 + 15 * 100) / 31 / 100)
    expect(wall.size).toBe(100)
    expect(walls(book(...held(31, [[50, 500]])), MINUTE)).toMatchObject([{ intensity: 1, size: 500 }])
  })

  test('a wall is alive while its last sample is at most 20 s before the last of all', () => {
    const gone = (n: number) => walls(book(...held(31, [[50, 80]]), ...held(n, [])), MINUTE)[0].alive
    // Its last at 60 s, the last of all at 80 s, then 82 s
    expect(gone(10)).toBe(true)
    expect(gone(11)).toBe(false)
  })

  test('dimmest first', () => {
    const samples = book(...held(31, [[50, 90], [51, 70], [52, 80]]))
    expect(walls(samples, MINUTE).map((wall) => wall.price)).toEqual([51, 52, 50])
  })

  test('no samples, no walls', () => {
    expect(walls([], MINUTE)).toEqual([])
  })
})

describe('wallSize', () => {
  test('shares as they are under a thousand', () => {
    expect(wallSize(850)).toBe('850')
  })

  test('thousands with a decimal under ten thousand, none from there', () => {
    expect(wallSize(1200)).toBe('1.2k')
    expect(wallSize(1000)).toBe('1k')
    expect(wallSize(12_340)).toBe('12k')
  })

  test('millions likewise', () => {
    expect(wallSize(1_200_000)).toBe('1.2M')
    expect(wallSize(15_000_000)).toBe('15M')
  })

  test('what rounds up to the next unit is said in it', () => {
    expect(wallSize(999.6)).toBe('1k')
    expect(wallSize(999_999)).toBe('1M')
  })
})

describe('volumeTooltip', () => {
  test('volume alone without RVOL', () => {
    const lines = volumeTooltip(1_700_000_000, 1234567)
    expect(lines).toHaveLength(2)
    expect(lines[1]).toBe('Volume 1,234,567')
  })
  test('RVOL with one decimal', () => {
    expect(volumeTooltip(1_700_000_000, 500, 1.84).at(-1)).toBe('RVOL 1.8×')
  })
})
