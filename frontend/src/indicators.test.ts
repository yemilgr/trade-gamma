import { describe, expect, test } from 'vitest'
import {
  INDICATORS,
  INDICATOR_GROUPS,
  atr,
  cvd,
  atrLevels,
  atrVsExpectedMove,
  atrPercentsOf,
  dailyAverage,
  maSourceOf,
  maSourcesOf,
  DEFAULT_MA_SOURCES,
  indicatorLines,
  indicatorStatuses,
  indicatorSummary,
  openingRange,
  sma,
  ema,
  emaCloud,
  vwap,
  overnightLevels,
  pairOf,
  premarketLevels,
  previousDayLevels,
  rvol,
  rvolBucket,
  vwapBands,
  withLiveCandle,
} from './indicators.ts'
import type { Interval } from './interval.ts'
import type { Candle } from './types.ts'

// 2026-10-22 and 2026-10-23, 9:30 ET (13:30 UTC)
const THU_OPEN = Date.UTC(2026, 9, 22, 13, 30) / 1000
const FRI_OPEN = Date.UTC(2026, 9, 23, 13, 30) / 1000
// 2026-10-19 (Monday) 20:00 ET and 2026-10-20 00:05 ET: both of Tuesday's Globex session (spec 71)
const MON_EVENING = Date.UTC(2026, 9, 20, 0, 0) / 1000
const TUE_AFTER_MIDNIGHT = Date.UTC(2026, 9, 20, 4, 5) / 1000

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

describe("the session's estimated CVD", () => {
  // A candle with a range of 10 to 20, closing at `close`; volume 100
  const at = (time: number, close: number, volume: number | null = 100, open = 15): Candle => ({
    time,
    open,
    high: 20,
    low: 10,
    close,
    volume,
  })

  test('adds each candle\'s delta: all volume at the high, none in the middle, minus all of it at the low', () => {
    const candles = [at(THU_OPEN, 20), at(THU_OPEN + 300, 15), at(THU_OPEN + 600, 10)]
    expect(cvd(candles)).toEqual([
      [
        { time: THU_OPEN, value: 100 },
        { time: THU_OPEN + 300, value: 100 },
        { time: THU_OPEN + 600, value: 0 },
      ],
    ])
  })

  test('takes the share of the volume from where the candle closes in its range', () => {
    expect(cvd([at(THU_OPEN, 17.5, 200)])[0][0].value).toBeCloseTo(100)
  })

  test('a candle with no range counts by its close against its open', () => {
    const flat = (time: number, open: number, close: number): Candle => ({
      time,
      open,
      high: 10,
      low: 10,
      close,
      volume: 50,
    })
    const [points] = cvd([flat(THU_OPEN, 9, 10), flat(THU_OPEN + 300, 10, 10), flat(THU_OPEN + 600, 11, 10)])
    expect(points.map((p) => p.value)).toEqual([50, 50, 0])
  })

  test("is the last session's alone, starting from zero at its first candle", () => {
    const candles = [at(THU_OPEN, 20), at(FRI_OPEN, 20), at(FRI_OPEN + 300, 10)]
    expect(cvd(candles)).toEqual([
      [
        { time: FRI_OPEN, value: 100 },
        { time: FRI_OPEN + 300, value: 0 },
      ],
    ])
  })

  test('has no points for candles with no volume, as an index\'s', () => {
    expect(cvd([at(THU_OPEN, 20, null), at(THU_OPEN + 300, 10, null)])).toEqual([])
    expect(cvd([])).toEqual([])
  })

  test('moves its last point with the live candle', () => {
    const candles = [at(THU_OPEN, 20)]
    const live = withLiveCandle(candles, at(THU_OPEN + 300, 10))
    expect(cvd(live)[0].map((p) => p.value)).toEqual([100, 0])
    const moved = withLiveCandle(live, at(THU_OPEN + 300, 20))
    expect(cvd(moved)[0].map((p) => p.value)).toEqual([100, 200])
  })

  test('is an indicator of the Volume group after the VWAP, with its notices', () => {
    expect(INDICATOR_GROUPS[0].ids).toEqual(['vwap', 'cvd', 'rvol'])
    const index = [at(THU_OPEN, 20, null), at(THU_OPEN + 300, 10, null)]
    expect(indicatorLines(index, '5m').cvd.notice).toEqual({ text: 'no volume', disables: true })
    expect(indicatorLines([at(THU_OPEN, 20)], '1d').cvd).toEqual({
      segments: [],
      notice: { text: 'not on 1d', disables: true },
    })
    expect(indicatorLines([at(THU_OPEN, 20)], '5m').cvd.segments).toHaveLength(1)
  })

  test('starts at the first pre-market candle when they are there, as the VWAP does', () => {
    const pre: Candle = { ...at(FRI_OPEN - 3600, 20), premarket: true }
    const lines = indicatorLines([at(FRI_OPEN, 20), pre].sort((a, b) => a.time - b.time), '5m')
    expect(lines.cvd.segments[0][0].time).toBe(FRI_OPEN - 3600)
    expect(lines.cvd.segments[0].at(-1)?.value).toBe(200)
  })
})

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

  test('restarts at the first candle of the session the candles carry, not at midnight ET', () => {
    // Monday 19:50 ET is of Monday's Globex session, Monday 20:00 ET already of Tuesday's
    const candles: Candle[] = [
      { ...bar(MON_EVENING - 600, 12, 8, 10, 100), session: '2026-10-19' },
      { ...bar(MON_EVENING, 33, 27, 30, 500), session: '2026-10-20' },
      { ...bar(TUE_AFTER_MIDNIGHT, 42, 39, 39, 500), session: '2026-10-20' },
    ]
    expect(vwap(candles)).toEqual([
      [
        { time: MON_EVENING, value: 30 },
        { time: TUE_AFTER_MIDNIGHT, value: 35 },
      ],
    ])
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
    vwapBand: false, cvd: false, rvol: false,
    ema9: false,
    ema21: false,
    emaCloud: false,
    sma20: true,
    sma50: true,
    sma200: true,
    previousDay: false,
    premarketRange: false,
    openingRange: false,
    atr: false,
  }
  // What the chart says of each indicator over these candles
  const over = (candles: Candle[]) => indicatorStatuses(indicatorLines(candles, '1h'))

  test('the titles of those on that are drawn, in order', () => {
    const statuses = over(candlesAt(THU_OPEN, closes(200)))
    expect(
      indicatorSummary(
        {
          vwap: true,
          vwapBand: false, cvd: false, rvol: false,
          ema9: false,
          ema21: false,
          emaCloud: false,
          sma20: true,
          sma50: false,
          sma200: true,
          previousDay: false,
          premarketRange: false,
          openingRange: false,
          atr: false,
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
          vwapBand: false, cvd: false, rvol: false,
          ema9: false,
          ema21: false,
          emaCloud: false,
          sma20: false,
          sma50: false,
          sma200: false,
          previousDay: false,
          premarketRange: false,
          openingRange: false,
          atr: false,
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

  test('takes the sessions the candles carry: Monday evening is already of the next session', () => {
    const session = [
      { ...bar(MON_EVENING - 600, 60, 30, 45, 10), session: '2026-10-19' },
      { ...bar(MON_EVENING, 90, 10, 50, 10), session: '2026-10-20' },
      { ...bar(TUE_AFTER_MIDNIGHT, 52, 48, 50, 10), session: '2026-10-20' },
    ]
    const { pdh, pdl } = previousDayLevels(session)
    expect(pdh).toEqual([
      [
        { time: MON_EVENING, value: 60 },
        { time: TUE_AFTER_MIDNIGHT, value: 60 },
      ],
    ])
    expect(pdl[0].map((p) => p.value)).toEqual([30, 30])
  })

  test('none with one session: no previous session, and its switch disabled', () => {
    expect(previousDayLevels(candles.slice(0, 2))).toEqual({
      pdh: [],
      pdl: [],
    })
    expect(indicatorLines(candles.slice(0, 2), '5m').previousDay.notice).toEqual({
      text: 'no previous session',
      disables: true,
    })
  })
})

describe('the pre-market high and low', () => {
  const PRE = Date.UTC(2026, 9, 23, 8, 0) / 1000
  const early = (time: number, high: number, low: number): Candle => ({ ...bar(time, high, low, low, 10), premarket: true })
  const yesterday = [early(PRE - 86400, 90, 10), bar(THU_OPEN, 55, 40, 45, 10)]
  const premarket = [early(PRE, 52, 48), early(PRE + 300, 54, 49)]

  test("are those of the last session's pre-market, from its first candle to its last, as it runs", () => {
    const { pmh, pml } = premarketLevels([...yesterday, ...premarket])
    expect(pmh).toEqual([
      [
        { time: PRE, value: 54 },
        { time: PRE + 300, value: 54 },
      ],
    ])
    expect(pml[0].map((p) => p.value)).toEqual([48, 48])
  })

  test('stay as they were after the open, whatever the regular hours reach', () => {
    const { pmh, pml } = premarketLevels([...yesterday, ...premarket, bar(FRI_OPEN, 99, 1, 50, 10)])
    expect([pmh[0].at(-1), pml[0].at(-1)]).toEqual([
      { time: FRI_OPEN, value: 54 },
      { time: FRI_OPEN, value: 48 },
    ])
  })

  test("are none without the last session's pre-market candles, and say why", () => {
    const candles = [...yesterday, bar(FRI_OPEN, 52, 48, 50, 10)]
    expect(premarketLevels(candles)).toEqual({ pmh: [], pml: [] })
    const notice = (interval: Interval) => indicatorLines(candles, interval).premarketRange.notice
    expect(notice('5m')).toEqual({ text: 'needs pre-market candles', disables: true })
    expect(notice('1h')).toEqual({ text: 'not on 1h', disables: true })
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

  test('takes a session to be the one its candles carry, not their date in ET', () => {
    // 20:00 ET on Monday and on Tuesday: carried as one session, they're never compared;
    // carried as two, the second is compared with the first
    const evening = (time: number, session: string, volume: number): Candle => ({
      time, open: 10, high: 11, low: 9, close: 10, volume, session,
    })
    const oneSession = [evening(MON_EVENING, '2026-10-20', 100), evening(MON_EVENING + DAY, '2026-10-20', 300)]
    expect(rvol(oneSession, 1)).toEqual([])
    const twoSessions = [evening(MON_EVENING, '2026-10-20', 100), evening(MON_EVENING + DAY, '2026-10-21', 300)]
    expect(rvol(twoSessions, 1)).toEqual([[{ time: MON_EVENING + DAY, value: 3 }]])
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
    const settings = { orMinutes: 15 as const, atrPercents: [] as const, maSources: DEFAULT_MA_SOURCES }
    const forming = indicatorLines(every(300, THU_OPEN, [100, 105]), '5m', settings).openingRange
    expect(forming.notice).toEqual({ text: 'forming until 09:45', disables: false })
    const late = indicatorLines(every(300, THU_OPEN + 300, [100, 105]), '5m', settings).openingRange
    expect(late.notice).toEqual({ text: 'no opening candles', disables: false })
    const hours = indicatorLines(every(3600, THU_OPEN, [100, 105]), '1h', { orMinutes: 30, atrPercents: [], maSources: DEFAULT_MA_SOURCES }).openingRange
    expect(hours.notice).toEqual({ text: "range doesn't fit 1h candles", disables: true })
    const ready = indicatorLines(every(300, THU_OPEN, [100, 105, 95, 110]), '5m', settings).openingRange
    expect(ready.notice).toBeNull()
  })

  test('is in the summary with its duration, only when on and drawn', () => {
    const candles = every(300, THU_OPEN, [100, 105, 95, 110])
    const settings = { orMinutes: 15 as const, atrPercents: [] as const, maSources: DEFAULT_MA_SOURCES }
    const statuses = indicatorStatuses(indicatorLines(candles, '5m', settings))
    const off = Object.fromEntries(INDICATORS.map(({ id }) => [id, false])) as Parameters<typeof indicatorSummary>[0]
    expect(indicatorSummary({ ...off, openingRange: true }, statuses, settings)).toBe('OR 15')
    expect(indicatorSummary({ ...off, openingRange: true }, statuses, { orMinutes: 30, atrPercents: [], maSources: DEFAULT_MA_SOURCES })).toBe('OR 30')
    expect(indicatorSummary(off, statuses, settings)).toBe('none')
    const forming = indicatorStatuses(indicatorLines(candles.slice(0, 2), '5m', settings))
    expect(indicatorSummary({ ...off, openingRange: true }, forming, settings)).toBe('none')
  })
})

// A daily bar, as the backend times it (09:30 ET), of the n-th day after 2026-09-01, with these prices
function dailyBar(n: number, high: number, low: number, close: number): Candle {
  return { time: Date.UTC(2026, 8, 1 + n, 13, 30) / 1000, open: close, high, low, close, volume: 1000 }
}

// Days 0–14 closing at 100 in a 2 point range, then a day gapping up to 110
function gappedDailies(): Candle[] {
  const flat = Array.from({ length: 15 }, (_, n) => dailyBar(n, 101, 99, 100))
  return [...flat, dailyBar(15, 111, 109, 110)]
}

// The chart's candles of the n-th day: two 5 minute candles from 10:00 ET
function sessionOf(n: number): Candle[] {
  const time = Date.UTC(2026, 8, 1 + n, 14, 0) / 1000
  return [
    { time, open: 111, high: 112, low: 108, close: 111, volume: 1000 },
    { time: time + 300, open: 111, high: 112, low: 110, close: 111, volume: 1000 },
  ]
}

describe('the ATR', () => {
  test('is the 14 day Wilder average of the daily true range, the gap included', () => {
    // 14 ranges of 2, then 11 (the gap: 111 − 100): (2 × 13 + 11) / 14
    expect(atr(gappedDailies(), sessionOf(16))).toBeCloseTo(37 / 14, 10)
  })

  test('goes on smoothing every daily bar after the first 14 ranges', () => {
    const daily = [...gappedDailies(), dailyBar(16, 111, 109, 110)]
    expect(atr(daily, sessionOf(17))).toBeCloseTo(((37 / 14) * 13 + 2) / 14, 10)
  })

  test("leaves out the daily bars of the last session's day and after, so the one in progress counts for nothing", () => {
    const daily = [...gappedDailies(), dailyBar(16, 300, 1, 250), dailyBar(17, 300, 1, 250)]
    expect(atr(daily, sessionOf(16))).toBeCloseTo(37 / 14, 10)
  })

  test('needs 15 daily bars before the last session', () => {
    const flat = Array.from({ length: 15 }, (_, n) => dailyBar(n, 101, 99, 100))
    expect(atr(flat.slice(0, 14), sessionOf(16))).toBeNull()
    expect(atrLevels(sessionOf(16), flat.slice(0, 14), [100])).toEqual({ status: 'too-few-days', levels: [] })
    expect(atr(flat, sessionOf(16))).toBeCloseTo(2, 10)
    expect(atr(gappedDailies(), [])).toBeNull()
  })

  test("is not changed by the chart's candles: their interval, pre-market or a live candle", () => {
    const daily = gappedDailies()
    const session = sessionOf(16)
    const premarket: Candle = { ...session[0], time: session[0].time - 3600, high: 300, low: 1, premarket: true }
    const live = withLiveCandle(session, { ...session[1], high: 300, low: 1, close: 250 })
    for (const candles of [session.slice(0, 1), [premarket, ...session], live]) {
      expect(atr(daily, candles)).toBeCloseTo(37 / 14, 10)
    }
  })

  test("takes the last session to be the one its candles carry: day 15's bar is before day 16's evening start", () => {
    // 20:00 ET of day 15 (2026-09-16), already of day 16's Globex session
    const evening: Candle = { ...sessionOf(16)[0], time: Date.UTC(2026, 8, 17, 0, 0) / 1000, session: '2026-09-17' }
    expect(atr(gappedDailies(), [evening])).toBeCloseTo(37 / 14, 10)
  })

  test('works without volume, as for an index', () => {
    const daily = gappedDailies().map((c) => ({ ...c, volume: null }))
    expect(atr(daily, sessionOf(16))).toBeCloseTo(37 / 14, 10)
  })
})

describe('the ATR levels', () => {
  const ATR = 37 / 14

  test("are the last daily bar's close and the chosen percents of the ATR either side of it, from the top down", () => {
    const { status, levels } = atrLevels(sessionOf(16), gappedDailies(), [50, 100])
    expect(status).toBe('ready')
    expect(levels.map((level) => level.label)).toEqual(['+1 ATR', '+50%', 'PC', '−50%', '−1 ATR'])
    const prices = levels.map((level) => level.segments[0][0].value)
    ;[110 + ATR, 110 + ATR / 2, 110, 110 - ATR / 2, 110 - ATR].forEach((price, i) => {
      expect(prices[i]).toBeCloseTo(price, 10)
    })
  })

  test('run over the last session, from its first candle to its last', () => {
    const candles = [...sessionOf(15), ...sessionOf(16)]
    const { levels } = atrLevels(candles, gappedDailies(), [100])
    for (const level of levels) expect(level.segments[0].map((p) => p.time)).toEqual([candles[2].time, candles[3].time])
  })

  test("of a past session are its own: from the daily bars before its day, those after left out", () => {
    // Day 15's: 14 ranges of 2 and day 14's close
    const { levels } = atrLevels(sessionOf(15), gappedDailies(), [100])
    expect(levels.map((level) => level.segments[0][0].value)).toEqual([102, 100, 98])
  })
})

describe('the percents the ATR levels draw', () => {
  test('are read as the valid ones in order, all four if the value is not a list or names none', () => {
    expect(atrPercentsOf([100, 50, 7])).toEqual([50, 100])
    expect(atrPercentsOf([])).toEqual([])
    expect(atrPercentsOf(undefined)).toEqual([25, 50, 75, 100])
    expect(atrPercentsOf('50')).toEqual([25, 50, 75, 100])
    expect(atrPercentsOf([7, 'x'])).toEqual([25, 50, 75, 100])
  })
})

describe('the ATR levels as an indicator', () => {
  const settings = { orMinutes: 15 as const, atrPercents: [50, 100] as const, maSources: DEFAULT_MA_SOURCES }

  test('draw the previous close as their line, and are summarised as ATR when on', () => {
    const candles = sessionOf(16)
    const lines = indicatorLines(candles, '5m', settings, gappedDailies())
    expect(lines.atr.segments).toEqual([candles.map(({ time }) => ({ time, value: 110 }))])
    expect(lines.atr.notice).toBeNull()
    const statuses = indicatorStatuses(lines)
    const on = { ...Object.fromEntries(INDICATORS.map(({ id }) => [id, false])), atr: true } as never
    expect(indicatorSummary(on, statuses, settings)).toBe('ATR')
  })

  test('say they need 15 daily candles, while those load or if the ticker has fewer, without disabling their switch', () => {
    for (const daily of [undefined, gappedDailies().slice(3)]) {
      const { atr: line } = indicatorLines(sessionOf(16), '5m', settings, daily)
      expect(line.segments).toEqual([])
      expect(line.notice).toEqual({ text: 'needs 15 daily candles', disables: false })
    }
  })

  test('say nothing while a ticker loads, and are not on 1d', () => {
    expect(indicatorLines([], '5m', settings, gappedDailies()).atr.notice).toBeNull()
    const daily = indicatorLines(gappedDailies(), '1d', settings, gappedDailies()).atr
    expect(daily.segments).toEqual([])
    expect(daily.notice).toEqual({ text: 'not on 1d', disables: true })
  })
})

describe('the ATR against the expected move', () => {
  test('says both to the cent and the expected move as a percent of the ATR', () => {
    expect(atrVsExpectedMove(3.2, 3.9)).toBe('ATR 3.20 · EM 3.90 (122% of ATR)')
    expect(atrVsExpectedMove(4, 2)).toBe('ATR 4.00 · EM 2.00 (50% of ATR)')
  })

  test('says nothing without either', () => {
    expect(atrVsExpectedMove(null, 3.9)).toBeNull()
    expect(atrVsExpectedMove(3.2, null)).toBeNull()
    expect(atrVsExpectedMove(0, 3.9)).toBeNull()
  })

  test('has the ATR from the statuses of the candles on the chart', () => {
    const statuses = indicatorStatuses(indicatorLines(sessionOf(16), '5m', undefined, gappedDailies()))
    expect(statuses.atr.value).toBeCloseTo(37 / 14, 10)
    expect(indicatorStatuses(indicatorLines(sessionOf(16), '5m')).atr.value ?? null).toBeNull()
  })
})

describe('the pre-market candles', () => {
  // 4:00 to 9:25 ET of the Friday, before its regular candles
  const PRE_FRI = Date.UTC(2026, 9, 23, 8, 0) / 1000
  const premarket: Candle[] = Array.from({ length: 66 }, (_, i) => ({
    time: PRE_FRI + i * 300,
    open: 900,
    high: 950,
    low: 850,
    close: 900 + i,
    volume: 5_000_000,
    premarket: true,
  }))

  const wave = (n: number) => Array.from({ length: n }, (_, i) => 100 + Math.sin(i / 5) * 3 + i * 0.05)
  const thursday = candlesAt(THU_OPEN, wave(78))
  const friday = candlesAt(FRI_OPEN, wave(78))
  const without = indicatorLines([...thursday, ...friday], '5m')
  const withPremarket = indicatorLines([...thursday, ...premarket, ...friday], '5m')

  test('start the VWAP at the first of them and count them in the averages and the RVOL', () => {
    expect(withPremarket.vwap.segments[0][0].time).toBe(PRE_FRI)
    expect(withPremarket.vwap.segments[0].length).toBe(without.vwap.segments[0].length + premarket.length)
    expect(withPremarket.sma20.segments[0].at(-1)).not.toEqual(without.sma20.segments[0].at(-1))
    expect(withPremarket.ema9.segments[0].length).toBe(without.ema9.segments[0].length + premarket.length)
  })

  test('leave the opening range and the previous day\'s levels as they are', () => {
    expect(withPremarket.openingRange.segments).toEqual(without.openingRange.segments)
    expect(without.openingRange.segments.length).toBeGreaterThan(0)
    // The levels are of Thursday's regular hours, drawn from the Friday's first candle, the pre-market's
    expect(withPremarket.previousDay.segments[0][0].value).toBe(without.previousDay.segments[0][0].value)
    expect(withPremarket.previousDay.segments[0][0].time).toBe(PRE_FRI)
  })

  test('are the same as no candles of them: without any, nothing changes', () => {
    expect(indicatorLines([...thursday, ...friday], '5m')).toEqual(without)
  })
})

describe('INDICATOR_GROUPS', () => {
  test('every indicator but the VWAP band is in exactly one group', () => {
    const grouped = INDICATOR_GROUPS.flatMap(({ ids }) => ids).sort()
    const all = INDICATORS.filter(({ id }) => id !== 'vwapBand').map(({ id }) => id).sort()
    expect(grouped).toEqual(all)
  })
})

const allDaily = maSourcesOf({ ema9: 'daily', ema21: 'daily', emaCloud: 'daily', sma20: 'daily', sma50: 'daily', sma200: 'daily' })
const base = { orMinutes: 15 as const, atrPercents: [] as const, maSources: DEFAULT_MA_SOURCES }

// One daily candle per weekday from 2026-09-01 (a Tuesday) at 09:30 ET, closing at 100, 101, 102…
function dailies(count: number): Candle[] {
  const out: Candle[] = []
  for (let n = 0, day = 0; n < count; day++) {
    const date = new Date(Date.UTC(2026, 8, 1 + day, 13, 30))
    if (date.getUTCDay() === 0 || date.getUTCDay() === 6) continue
    const close = 100 + n++
    out.push({ time: date.getTime() / 1000, open: close, high: close, low: close, close, volume: 1000 })
  }
  return out
}

describe('a moving average on the daily source', () => {
  // 2026-09-01 is day 0: SMA 3 at day d (the d-th weekday) is its close minus 1
  const daily = dailies(10)
  const at = (iso: string) => Date.parse(`${iso}T14:00:00Z`) / 1000
  const intraday = (...isos: string[]): Candle[] =>
    isos.flatMap((iso) => [0, 300].map((s) => ({ time: at(iso) + s, open: 1, high: 1, low: 1, close: 1, volume: 1 })))

  test("gives each session the average at the previous day's close, never its own", () => {
    // Fri 09-11 is the 9th weekday (close 108): the SMA 3 at Thu 09-10 is mean(105, 106, 107) = 106
    const [stretch] = dailyAverage(daily, intraday('2026-09-11'), 'sma', 3)
    expect(stretch.map((p) => p.value)).toEqual([106, 106])
  })

  test('is one flat stretch per session, so nothing joins two sessions', () => {
    const segments = dailyAverage(daily, intraday('2026-09-10', '2026-09-11'), 'sma', 3)
    expect(segments.map((s) => s[0].value)).toEqual([105, 106])
    expect(segments.every((s) => s.length === 2)).toBe(true)
  })

  test('groups the candles by the session they carry: Thursday evening is of Friday', () => {
    // 20:00 ET on Thu 09-10 carrying Fri 09-11's session, then Fri 09-11's morning: one stretch, Friday's value
    const evening: Candle = { time: Date.parse('2026-09-11T00:00:00Z') / 1000, open: 1, high: 1, low: 1, close: 1, volume: 1, session: '2026-09-11' }
    const segments = dailyAverage(daily, [evening, ...intraday('2026-09-11')], 'sma', 3)
    expect(segments.map((s) => s.map((p) => p.value))).toEqual([[106, 106, 106]])
  })

  test('uses the last day before a weekend or holiday', () => {
    const [stretch] = dailyAverage(daily, intraday('2026-09-14'), 'sma', 3)
    expect(stretch[0].value).toBe(107)
  })

  test('has no stretch for a session with fewer than N daily bars before it', () => {
    expect(dailyAverage(daily, intraday('2026-09-03'), 'sma', 3)).toEqual([])
    expect(dailyAverage([], intraday('2026-09-11'), 'ema', 9)).toEqual([])
  })

  test('is what the indicators draw with the daily source, and the same as before with the current one', () => {
    const candles = intraday('2026-10-12')
    const sma3 = INDICATORS.find(({ id }) => id === 'sma20')!
    const daily20 = dailies(30)
    const daily20Lines = indicatorLines(candles, '5m', { ...base, maSources: allDaily }, daily20)
    expect(daily20Lines.sma20.segments.length).toBeGreaterThan(0)
    expect(sma3.notice('5m', candles, { ...base, maSources: allDaily }).text).toBe('too few daily candles')
    expect(indicatorLines(candles, '5m', base, daily20).sma20.notice?.text).toBe('too few candles at 5m')
  })

  test('changes nothing on a 1d chart', () => {
    const lines = indicatorLines(daily, '1d', { ...base, maSources: allDaily }, daily)
    expect(lines.sma20.notice?.text).toBe('too few candles at 1d')
    expect(indicatorLines(daily, '1d', base).sma20).toEqual(lines.sma20)
  })

  test('draws no PDH, PDL or ATR levels on a 1d chart, with the "not on 1d" notice', () => {
    const lines = indicatorLines(daily, '1d', base, daily)
    for (const id of ['previousDay', 'premarketRange', 'atr'] as const) {
      expect(lines[id].segments).toEqual([])
      expect(lines[id].notice).toEqual({ text: 'not on 1d', disables: true })
    }
    expect(lines.atr.value).toBeUndefined()
  })

  test('colors the EMA cloud per session by which EMA is higher', () => {
    const candles = intraday('2026-09-30')
    const lines = indicatorLines(candles, '5m', { ...base, maSources: allDaily }, dailies(60))
    // Rising closes: the EMA 9 is over the EMA 21
    expect(lines.emaCloud.segments.length).toBe(1)
    const cloud = INDICATORS.find(({ id }) => id === 'emaCloud')!
    const context = { ...base, maSources: allDaily, interval: '5m' as const, daily: dailies(60) }
    expect(cloud.tones!(candles, context)).toEqual(['up'])
  })

  test("is chosen for each average apart: one on daily leaves the others on the chart's candles", () => {
    const candles = intraday('2026-11-20')
    const only50 = { ...base, maSources: { ...DEFAULT_MA_SOURCES, sma50: 'daily' as const } }
    const lines = indicatorLines(candles, '5m', only50, dailies(60))
    expect(lines.sma50.segments.length).toBe(1)
    expect(lines.sma20.segments).toEqual([])
    expect(lines.sma20.notice?.text).toBe('too few candles at 5m')
    expect(lines.sma50.notice).toBeNull()
  })

  test('is read from a value for each average, the current timeframe for any it doesn\'t name', () => {
    expect(maSourcesOf({ sma50: 'daily', ema9: 'x' })).toEqual({ ...DEFAULT_MA_SOURCES, sma50: 'daily' })
    expect(maSourcesOf(undefined)).toEqual(DEFAULT_MA_SOURCES)
    expect(maSourcesOf('daily')).toEqual(DEFAULT_MA_SOURCES)
  })

  test('is read from a value, the current timeframe unless it says daily', () => {
    expect(maSourceOf('daily')).toBe('daily')
    expect(maSourceOf('weekly')).toBe('current')
    expect(maSourceOf(undefined)).toBe('current')
  })
})

// A future's candles (spec 71): 30m ones at an ET time of December (UTC-5), carrying their Globex session and,
// outside the regular hours (9:30-16:00 ET), the overnight mark
describe("a future's session", () => {
  const future = (day: number, clock: string, session: number, high: number, low: number, close: number, volume = 100): Candle => {
    const minutes = Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3))
    const regular = minutes >= 570 && minutes < 960
    return {
      ...bar(Date.parse(`2026-12-${day}T${clock}:00-05:00`) / 1000, high, low, close, volume),
      session: `2026-12-${session}`,
      ...(regular ? {} : { overnight: true }),
    }
  }
  // Monday's session (the 14th): from Sunday 18:00, regular hours, and the 16:00-17:00 stretch after them
  const monday = [
    future(13, '18:00', 14, 20, 10, 15),
    future(13, '18:30', 14, 22, 12, 18),
    future(14, '09:30', 14, 30, 16, 25),
    future(14, '10:00', 14, 32, 24, 28),
    future(14, '15:30', 14, 29, 20, 22),
    future(14, '16:00', 14, 90, 1, 50),
  ]
  // Tuesday's, in progress: its evening, then the night
  const tuesday = [
    future(14, '18:00', 15, 40, 35, 38, 500),
    future(14, '18:30', 15, 41, 36, 40, 500),
    future(15, '00:00', 15, 45, 34, 44, 500),
  ]

  test('has its VWAP restart at the 18:00 candle, whatever the day before had', () => {
    const [stretch] = vwap([...monday, ...tuesday])
    expect(stretch.map((point) => point.time)).toEqual(tuesday.map((candle) => candle.time))
    // The first candle's typical price alone: (40 + 35 + 38) / 3
    expect(stretch[0].value).toBeCloseTo(37.6667, 3)
  })

  test('has moving averages and RVOL that count the overnight candles', () => {
    expect(sma([...monday, ...tuesday], 3)[0]).toHaveLength(monday.length + tuesday.length - 2)
    // The same time of day, 18:00, of the sessions before: here the session before alone
    const sessions = [future(13, '18:00', 14, 20, 10, 15, 100), future(14, '18:00', 15, 20, 10, 15, 300)]
    expect(rvol(sessions, 1)).toEqual([[{ time: sessions[1].time, value: 3 }]])
  })

  test('has an opening range that starts at 9:30, as a stock\'s, with no overnight candle in it', () => {
    const { high, low, status } = openingRange(monday, 30, '30m')
    expect(status).toEqual({ state: 'ready' })
    // The 9:30 candle alone: the overnight's 22 and 10 are not in it
    expect(high[0].at(-1)!.value).toBe(30)
    expect(low[0].at(-1)!.value).toBe(16)
  })

  test('has the overnight range of the candles before the open of its session, not those after the close', () => {
    const { onh, onl } = overnightLevels(monday)
    // 22 and 10 of the evening: the 16:00 candle (90 and 1) is after the regular hours
    expect(onh).toEqual([
      [
        { time: monday[0].time, value: 22 },
        { time: monday.at(-1)!.time, value: 22 },
      ],
    ])
    expect(onl[0].map((point) => point.value)).toEqual([10, 10])
  })

  test('has its overnight range move while the night runs, as the pre-market\'s does', () => {
    const { onh, onl } = overnightLevels([...monday, ...tuesday])
    expect(onh[0].map((point) => [point.time, point.value])).toEqual([
      [tuesday[0].time, 45],
      [tuesday[2].time, 45],
    ])
    expect(onl[0].at(-1)!.value).toBe(34)
  })

  test('has no pre-market high and low, and the range\'s lines are called ONH and ONL', () => {
    expect(premarketLevels(monday)).toEqual({ pmh: [], pml: [] })
    expect(pairOf(INDICATORS.find(({ id }) => id === 'premarketRange')!, monday)).toEqual(['ONH', 'ONL'])
    expect(pairOf(INDICATORS.find(({ id }) => id === 'premarketRange')!, candlesAt(THU_OPEN, [1, 2]))).toEqual(['PMH', 'PML'])
    const lines = indicatorLines(monday, '30m').premarketRange
    expect(lines.segments[0][0].value).toBe(22)
  })

  test('says why it has no overnight range', () => {
    const noNight = monday.slice(2, 5)
    expect(indicatorLines(noNight, '30m').premarketRange.notice).toEqual({
      text: 'needs overnight candles',
      disables: true,
    })
  })

  test("has the previous day's high and low of the regular hours alone, the overnight on either side out", () => {
    const { pdh, pdl } = previousDayLevels([...monday, ...tuesday])
    expect(pdh[0][0].value).toBe(32)
    expect(pdl[0][0].value).toBe(16)
  })
})
