import { describe, expect, test } from 'vitest'
import {
  INDICATORS,
  indicatorLines,
  indicatorStatuses,
  indicatorSummary,
  openingRange,
  sma,
  ema,
  emaCloud,
  vwap,
  previousDayLevels,
  rvol,
  rvolBucket,
  vwapBands,
  withLiveCandle,
} from './indicators.ts'
import type { Candle } from './types.ts'

// 2026-10-22 and 2026-10-23, 9:30 ET (13:30 UTC)
const THU_OPEN = Date.UTC(2026, 9, 22, 13, 30) / 1000
const FRI_OPEN = Date.UTC(2026, 9, 23, 13, 30) / 1000

// 5m candles from a session's open with these closes, a 1 point range around each
function candlesAt(open: number, closes: number[]): Candle[] {
  return closes.map((close, index) => ({
    time: open + index * 300,
    open: close,
    high: close + 1,
    low: close - 1,
    close,
    volume: 1000,
  }))
}

describe('the moving average of N candles', () => {
  test('is the mean close of each candle and the N−1 before it', () => {
    const candles = candlesAt(THU_OPEN, [10, 11, 12, 16, 8])
    expect(sma(candles, 3)).toEqual([
      [
        { time: THU_OPEN + 600, value: 11 },
        { time: THU_OPEN + 900, value: 13 },
        { time: THU_OPEN + 1200, value: 12 },
      ],
    ])
  })

  test('has no point before the N-th candle', () => {
    const [segment] = sma(candlesAt(THU_OPEN, [10, 11, 12, 16]), 3)
    expect(segment[0].time).toBe(THU_OPEN + 600)
  })

  test('has no stretch with fewer than N candles', () => {
    expect(sma(candlesAt(THU_OPEN, [10, 11]), 3)).toEqual([])
    expect(sma([], 3)).toEqual([])
  })

  test('takes the candles of the session before, in one stretch', () => {
    const candles = [...candlesAt(THU_OPEN, [10, 20]), ...candlesAt(FRI_OPEN, [30, 40])]
    expect(sma(candles, 3)).toEqual([
      [
        { time: FRI_OPEN, value: 20 },
        { time: FRI_OPEN + 300, value: 30 },
      ],
    ])
  })
})

// A 5m candle at a time with its high, low, close and volume
function bar(
  time: number,
  high: number,
  low: number,
  close: number,
  volume: number | null,
): Candle {
  return { time, open: close, high, low, close, volume }
}

describe('the exponential moving average', () => {
  test('is seeded with the simple average and then follows the recurrence', () => {
    // period 3: k = 0.5; seed (10+11+12)/3 = 11; then 16*.5 + 11*.5 = 13.5
    const [segment] = ema(candlesAt(THU_OPEN, [10, 11, 12, 16]), 3)
    expect(segment).toEqual([
      { time: THU_OPEN + 600, value: 11 },
      { time: THU_OPEN + 900, value: 13.5 },
    ])
  })

  test('has no line with fewer candles than its period', () => {
    expect(ema(candlesAt(THU_OPEN, [10, 11]), 3)).toEqual([])
  })
})

describe("the session's VWAP", () => {
  test('weighs each candle by its typical price, (high + low + close) / 3', () => {
    // Typical prices 10, 20, 13
    const candles = [
      bar(THU_OPEN, 12, 8, 10, 100),
      bar(THU_OPEN + 300, 24, 15, 21, 300),
      bar(THU_OPEN + 600, 15, 11, 13, 600),
    ]
    expect(vwap(candles)).toEqual([
      [
        { time: THU_OPEN, value: 10 },
        { time: THU_OPEN + 300, value: 17.5 },
        { time: THU_OPEN + 600, value: 14.8 },
      ],
    ])
  })

  test("is the last session's alone, from its first candle", () => {
    const candles = [
      bar(THU_OPEN, 12, 8, 10, 100),
      bar(THU_OPEN + 300, 24, 15, 21, 300),
      bar(FRI_OPEN, 33, 27, 30, 500),
      bar(FRI_OPEN + 300, 42, 39, 39, 500),
    ]
    expect(vwap(candles)).toEqual([
      [
        { time: FRI_OPEN, value: 30 },
        { time: FRI_OPEN + 300, value: 35 },
      ],
    ])
  })

  test('a candle with no volume adds nothing, and has no point before the first with one', () => {
    const candles = [
      bar(THU_OPEN, 54, 48, 51, null),
      bar(THU_OPEN + 300, 12, 8, 10, 100),
      bar(THU_OPEN + 600, 63, 57, 60, null),
      bar(THU_OPEN + 900, 24, 15, 21, 300),
    ]
    expect(vwap(candles)).toEqual([
      [
        { time: THU_OPEN + 300, value: 10 },
        { time: THU_OPEN + 600, value: 10 },
        { time: THU_OPEN + 900, value: 17.5 },
      ],
    ])
  })

  test('a last session with no volume has no stretch, whatever the sessions before had', () => {
    const candles = [
      bar(THU_OPEN, 12, 8, 10, 100),
      bar(THU_OPEN + 300, 24, 15, 21, 300),
      bar(FRI_OPEN, 33, 27, 30, null),
    ]
    expect(vwap(candles)).toEqual([])
  })

  test("candles with no volume at all, as an index's, have none", () => {
    expect(vwap([bar(THU_OPEN, 12, 8, 10, null), bar(FRI_OPEN, 33, 27, 30, null)])).toEqual([])
  })
})

describe('the live candle', () => {
  const candles = candlesAt(THU_OPEN, [10, 11, 12])

  test('in progress, it moves the last point', () => {
    const live = { ...candles[2], close: 15 }
    expect(sma(withLiveCandle(candles, live), 3)[0].at(-1)).toEqual({
      time: THU_OPEN + 600,
      value: 12,
    })
  })

  test("in progress, it moves the VWAP's last point", () => {
    const session = [bar(THU_OPEN, 12, 8, 10, 100), bar(THU_OPEN + 300, 24, 15, 21, 100)]
    // Typical price 20 with 300 shares now, not 100
    const live = bar(THU_OPEN + 300, 24, 15, 21, 300)
    expect(vwap(withLiveCandle(session, live))[0].at(-1)).toEqual({
      time: THU_OPEN + 300,
      value: 17.5,
    })
  })

  test('a new one adds a point', () => {
    const [next] = candlesAt(THU_OPEN + 900, [16])
    expect(sma(withLiveCandle(candles, next), 3)[0].at(-1)).toEqual({
      time: THU_OPEN + 900,
      value: 13,
    })
  })

  test('one older than the last changes nothing', () => {
    const old = { ...candles[1], close: 50 }
    expect(withLiveCandle(candles, old)).toEqual(candles)
  })
})

const closes = (count: number) => Array.from({ length: count }, (_, index) => 100 + index)

// The candles of a session's open, at 5m, with 19 closes, and the 20th live
const NINETEEN = candlesAt(THU_OPEN, closes(19))
const TWENTIETH = candlesAt(THU_OPEN + 19 * 300, [200])[0]

describe('what each indicator draws, and says in the dropdown', () => {
  test('a moving average with fewer candles than its N: no line, and too few at the interval', () => {
    const lines = indicatorLines(candlesAt(THU_OPEN, closes(30)), '1h')
    const few = { text: 'too few candles at 1h', disables: false }
    expect(lines.sma50).toEqual({ segments: [], notice: few })
    expect(lines.sma200).toEqual({ segments: [], notice: few })
    expect(lines.sma20.notice).toBeNull()
    expect(lines.vwap.notice).toBeNull()
  })

  test("the VWAP with candles of no volume, as an index's: no line, and its switch disabled", () => {
    const candles = candlesAt(THU_OPEN, closes(30)).map((candle) => ({
      ...candle,
      volume: null,
    }))
    expect(indicatorLines(candles, '1h').vwap).toEqual({
      segments: [],
      notice: { text: 'no volume', disables: true },
    })
  })

  test('nothing, and nothing said, with no candles, while a ticker loads', () => {
    const lines = indicatorLines([], '1h')
    for (const { id } of INDICATORS) expect(lines[id]).toEqual({ segments: [], notice: null })
  })

  test('the live candle counts: the N-th draws the first point, with nothing said', () => {
    const { sma20 } = indicatorLines(withLiveCandle(NINETEEN, TWENTIETH), '5m')
    expect(sma20).toEqual({
      segments: [[{ time: TWENTIETH.time, value: 113.55 }]],
      notice: null,
    })
  })
})

describe('the VWAP band', () => {
  test('one standard deviation either side of the VWAP, volume-weighted', () => {
    // Typical prices 10 and 20 with equal volume: mean 15, deviation 5
    const { upper, lower } = vwapBands([
      bar(THU_OPEN, 10, 10, 10, 100),
      bar(THU_OPEN + 300, 20, 20, 20, 100),
    ])
    expect(upper).toEqual([
      [
        { time: THU_OPEN, value: 10 },
        { time: THU_OPEN + 300, value: 20 },
      ],
    ])
    expect(lower).toEqual([
      [
        { time: THU_OPEN, value: 10 },
        { time: THU_OPEN + 300, value: 10 },
      ],
    ])
  })

  test('none without volume', () => {
    expect(vwapBands([bar(THU_OPEN, 12, 8, 10, null)])).toEqual({
      upper: [],
      lower: [],
    })
  })
})

describe("the dropdown's summary", () => {
  const ALL_ON = {
    vwap: true,
    vwapBand: false, rvol: false,
    ema9: false,
    ema21: false,
    emaCloud: false,
    sma20: true,
    sma50: true,
    sma200: true,
    pdh: false,
    pdl: false,
    openingRange: false,
  }
  // What the chart says of each indicator over these candles
  const over = (candles: Candle[]) => indicatorStatuses(indicatorLines(candles, '1h'))

  test('the titles of those on that are drawn, in order', () => {
    const statuses = over(candlesAt(THU_OPEN, closes(200)))
    expect(
      indicatorSummary(
        {
          vwap: true,
          vwapBand: false, rvol: false,
          ema9: false,
          ema21: false,
          emaCloud: false,
          sma20: true,
          sma50: false,
          sma200: true,
          pdh: false,
          pdl: false,
          openingRange: false,
        },
        statuses,
      ),
    ).toBe('VWAP · 20 · 200')
  })

  test('none on', () => {
    const statuses = over(candlesAt(THU_OPEN, closes(200)))
    expect(
      indicatorSummary(
        {
          vwap: false,
          vwapBand: false, rvol: false,
          ema9: false,
          ema21: false,
          emaCloud: false,
          sma20: false,
          sma50: false,
          sma200: false,
          pdh: false,
          pdl: false,
          openingRange: false,
        },
        statuses,
      ),
    ).toBe('none')
  })

  test('not one that draws nothing: the VWAP with no volume, a moving average with too few candles', () => {
    const candles = candlesAt(THU_OPEN, closes(30)).map((candle) => ({
      ...candle,
      volume: null,
    }))
    expect(indicatorSummary(ALL_ON, over(candles))).toBe('20')
  })

  test('none while a ticker loads, when nothing is drawn', () => {
    expect(indicatorSummary(ALL_ON, over([]))).toBe('none')
  })

  test('one the live candle draws', () => {
    const statuses = over(withLiveCandle(NINETEEN, TWENTIETH))
    expect(indicatorSummary({ ...ALL_ON, vwap: false }, statuses)).toBe('20')
  })
})

describe('the previous day high and low', () => {
  const FRI = THU_OPEN + 86400
  const candles = [
    bar(THU_OPEN, 50, 40, 45, 10),
    bar(THU_OPEN + 300, 55, 42, 50, 10),
    bar(FRI, 52, 48, 50, 10),
    bar(FRI + 300, 53, 49, 51, 10),
  ]

  test("the last session's levels are the one before's high and low, from its first candle to its last", () => {
    const { pdh, pdl } = previousDayLevels(candles)
    expect(pdh).toEqual([
      [
        { time: FRI, value: 55 },
        { time: FRI + 300, value: 55 },
      ],
    ])
    expect(pdl[0].map((p) => p.value)).toEqual([40, 40])
  })

  test('a single candle in the session is a lone point', () => {
    expect(previousDayLevels(candles.slice(0, 3)).pdh).toEqual([[{ time: FRI, value: 55 }]])
  })

  test('none with one session: no previous session, and its switch disabled', () => {
    expect(previousDayLevels(candles.slice(0, 2))).toEqual({
      pdh: [],
      pdl: [],
    })
    expect(indicatorLines(candles.slice(0, 2), '5m').pdh.notice).toEqual({
      text: 'no previous session',
      disables: true,
    })
  })
})

describe('the EMA Cloud', () => {
  // 21 flat closes at 100 (both EMAs 100), then these
  const flat = Array<number>(21).fill(100)
  const cloud = (after: number[]) => emaCloud(candlesAt(THU_OPEN, [...flat, ...after]))

  test('nothing with fewer than 21 candles', () => {
    expect(emaCloud(candlesAt(THU_OPEN, flat.slice(1))).upper).toEqual([])
  })

  test('nothing while the averages are equal and there is no state yet', () => {
    expect(cloud([]).upper).toEqual([])
  })

  test('green while the EMA 9 is over the EMA 21, between the two', () => {
    const { upper, lower, tones } = cloud([110])
    expect(tones).toEqual(['up'])
    const [high] = upper[0].slice(-1)
    const [low] = lower[0].slice(-1)
    expect(high.value).toBeCloseTo(100 + 10 * 0.2, 6)
    expect(low.value).toBeCloseTo(100 + 10 * (2 / 22), 6)
  })

  test('red while the EMA 9 is under the EMA 21', () => {
    expect(cloud([90]).tones).toEqual(['down'])
  })

  test('keeps green when a close falls under the EMA 9 but the EMA 9 is still over', () => {
    expect(cloud([110, 108, 100]).tones).toEqual(['up'])
  })

  test('changes color at the crossing, the stretches meeting there', () => {
    const { upper, lower, tones } = cloud([110, 108, 60, 50])
    expect(tones).toEqual(['up', 'down'])
    const cross = upper[0].at(-1)!
    expect(upper[1][0]).toEqual(cross)
    expect(lower[0].at(-1)).toEqual({ time: cross.time, value: cross.value })
    expect(lower[1][0]).toEqual({ time: cross.time, value: cross.value })
    // Between the two candles it falls between
    expect(cross.time).toBeGreaterThan(THU_OPEN + 21 * 300)
  })

  test('is on the dropdown with the others, and says why when it has nothing', () => {
    const lines = indicatorLines(candlesAt(THU_OPEN, flat.slice(1)), '5m')
    expect(lines.emaCloud.notice).toEqual({ text: 'too few candles at 5m', disables: true })
    expect(INDICATORS.map(({ id }) => id)).toContain('emaCloud')
  })

  test('follows the live candle', () => {
    const candles = candlesAt(THU_OPEN, [...flat, 110])
    const live = { ...candles.at(-1)!, close: 60 }
    expect(emaCloud(withLiveCandle(candles, live)).tones).toEqual(['down'])
  })
})

describe('the relative volume', () => {
  const DAY = 86400
  // One 5m candle at 9:30 ET on each of these days (Oct 2026: DST all through), with these volumes
  const days = (volumes: (number | null)[]): Candle[] =>
    volumes.map((volume, i) => ({
      time: THU_OPEN + i * DAY,
      open: 10,
      high: 11,
      low: 9,
      close: 10,
      volume,
    }))

  test('is the volume over the mean of the same time on the earlier sessions', () => {
    const [points] = rvol(days([100, 100, 100, 100, 100, 300]))
    expect(points).toEqual([{ time: THU_OPEN + 5 * DAY, value: 3 }])
  })

  test('has none with fewer earlier sessions than asked', () => {
    expect(rvol(days([100, 100, 100, 100, 300]))).toEqual([])
    expect(rvol(days([100, 100, 300]), 2)).toEqual([[{ time: THU_OPEN + 2 * DAY, value: 3 }]])
  })

  test('skips a candle without volume, and does not average it in', () => {
    const [points] = rvol(days([100, null, 100, 100, 100, 100, 200]), 5)
    expect(points.at(-1)).toEqual({ time: THU_OPEN + 6 * DAY, value: 2 })
  })

  test('never compares a candle with its own session', () => {
    // Two candles of one session at the same minute can't exist; two at different minutes don't mix
    const same = candlesAt(THU_OPEN, [10, 10, 10])
    expect(rvol(same, 1)).toEqual([])
  })

  test('has none for an index, whose candles have no volume', () => {
    expect(rvol(days([null, null, null, null, null, null]))).toEqual([])
  })

  test('buckets: normal under 1.5, elevated from 1.5, high from 3', () => {
    expect([1.49, 1.5, 2.99, 3].map(rvolBucket)).toEqual(['normal', 'elevated', 'elevated', 'high'])
  })
})

describe('the opening range', () => {
  const DAY = 86400
  // Candles every `seconds` from a session's open, with these closes, a 1 point range around each
  function every(seconds: number, open: number, closes: number[], volume: number | null = 1000): Candle[] {
    return closes.map((close, index) => ({
      time: open + index * seconds,
      open: close,
      high: close + 1,
      low: close - 1,
      close,
      volume,
    }))
  }

  test("is the first N minutes' high and low, from the first candle after them to the last", () => {
    const candles = every(300, THU_OPEN, [100, 105, 95, 110, 111, 112])
    const { high, low, status } = openingRange(candles, 15, '5m')
    expect(status).toEqual({ state: 'ready' })
    expect(high).toEqual([
      [
        { time: THU_OPEN + 900, value: 106 },
        { time: THU_OPEN + 1500, value: 106 },
      ],
    ])
    expect(low[0].map((point) => point.value)).toEqual([94, 94])
  })

  test('is a lone point when the first candle after the window is the last', () => {
    const { high } = openingRange(every(300, THU_OPEN, [100, 101]), 5, '5m')
    expect(high).toEqual([[{ time: THU_OPEN + 300, value: 101 }]])
  })

  test('draws nothing while the window forms, and says when it ends', () => {
    for (const closes of [[100], [100, 105], [100, 105, 95]]) {
      const result = openingRange(every(300, THU_OPEN, closes), 15, '5m')
      expect(result.high).toEqual([])
      expect(result.status).toEqual({ state: 'forming', until: '09:45' })
    }
    expect(openingRange(every(300, THU_OPEN, [100, 105]), 30, '5m').status).toEqual({
      state: 'forming',
      until: '10:00',
    })
  })

  test('has none for a session with no candle at the open', () => {
    const late = every(300, THU_OPEN + 300, [100, 105, 95, 110, 111])
    expect(openingRange(late, 15, '5m')).toEqual({ high: [], low: [], status: { state: 'no-candles' } })
    expect(openingRange([], 15, '5m').status).toEqual({ state: 'no-candles' })
  })

  test("has none when the candles don't divide the window", () => {
    const tens = every(600, THU_OPEN, [100, 105, 95, 110])
    expect(openingRange(tens, 15, '10m')).toEqual({ high: [], low: [], status: { state: 'not-divisible' } })
    expect(openingRange(tens, 30, '10m').status).toEqual({ state: 'ready' })
    const hours = every(3600, THU_OPEN, [100, 105])
    expect(openingRange(hours, 30, '1h').status).toEqual({ state: 'not-divisible' })
    expect(openingRange(every(900, THU_OPEN, [100, 105]), 15, '15m').status).toEqual({ state: 'ready' })
  })

  test('is fixed once the window is over: later candles change nothing', () => {
    const candles = every(300, THU_OPEN, [100, 105, 95, 110])
    const before = openingRange(candles, 15, '5m')
    const live = { time: THU_OPEN + 1200, open: 110, high: 500, low: 1, close: 110, volume: 1 }
    const after = openingRange(withLiveCandle(candles, live), 15, '5m')
    expect(after.high[0].map((point) => point.value)).toEqual([106, 106])
    expect(after.low[0].map((point) => point.value)).toEqual([94, 94])
    expect(before.high[0][0]).toEqual(after.high[0][0])
  })

  test("is the last session's alone, a past one's too", () => {
    const candles = [
      ...every(300, THU_OPEN, [100, 105, 95, 110]),
      ...every(300, THU_OPEN + DAY, [200, 205, 195, 210]),
    ]
    const { high, low } = openingRange(candles, 15, '5m')
    expect(high[0][0]).toEqual({ time: THU_OPEN + DAY + 900, value: 206 })
    expect(low[0][0].value).toBe(194)
  })

  test('needs no volume: an index has it', () => {
    const { status } = openingRange(every(300, THU_OPEN, [100, 105, 95, 110], null), 15, '5m')
    expect(status).toEqual({ state: 'ready' })
  })

  test('says in the dropdown why it has none, and disables the switch only for the interval', () => {
    const settings = { orMinutes: 15 as const }
    const forming = indicatorLines(every(300, THU_OPEN, [100, 105]), '5m', settings).openingRange
    expect(forming.notice).toEqual({ text: 'forming until 09:45', disables: false })
    const late = indicatorLines(every(300, THU_OPEN + 300, [100, 105]), '5m', settings).openingRange
    expect(late.notice).toEqual({ text: 'no opening candles', disables: false })
    const hours = indicatorLines(every(3600, THU_OPEN, [100, 105]), '1h', { orMinutes: 30 }).openingRange
    expect(hours.notice).toEqual({ text: "range doesn't fit 1h candles", disables: true })
    const ready = indicatorLines(every(300, THU_OPEN, [100, 105, 95, 110]), '5m', settings).openingRange
    expect(ready.notice).toBeNull()
  })

  test('is in the summary with its duration, only when on and drawn', () => {
    const candles = every(300, THU_OPEN, [100, 105, 95, 110])
    const settings = { orMinutes: 15 as const }
    const statuses = indicatorStatuses(indicatorLines(candles, '5m', settings))
    const off = Object.fromEntries(INDICATORS.map(({ id }) => [id, false])) as Parameters<typeof indicatorSummary>[0]
    expect(indicatorSummary({ ...off, openingRange: true }, statuses, settings)).toBe('OR 15')
    expect(indicatorSummary({ ...off, openingRange: true }, statuses, { orMinutes: 30 })).toBe('OR 30')
    expect(indicatorSummary(off, statuses, settings)).toBe('none')
    const forming = indicatorStatuses(indicatorLines(candles.slice(0, 2), '5m', settings))
    expect(indicatorSummary({ ...off, openingRange: true }, forming, settings)).toBe('none')
  })
})
