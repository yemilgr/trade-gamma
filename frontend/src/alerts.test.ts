import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  alertGex,
  alertPrefsOf,
  alerting,
  alertLevels,
  CandleLevels,
  candleLevels,
  Crossings,
  crossingSpeech,
  crossingText,
  loadAlertPrefs,
  WallChanges,
  RvolAlerts,
  rvolSpeech,
  rvolText,
  showsPremarket,
  wallSpeech,
  wallText,
  saveAlertPrefs,
  sourceChart,
  watchedCharts,
  type AlertLevel,
  type WallSource,
  type ShownChart,
} from './alerts.ts'
import type { OrMinutes } from './indicators.ts'
import type { Interval } from './interval.ts'
import { NOTHING_LOADED } from './loaded.ts'
import { stubStorage } from './prefsTestStorage.ts'
import type { BookSample, Candle } from './types.ts'

afterEach(() => vi.unstubAllGlobals())

// 10:42:07 ET on a Friday of December (UTC-5)
const NOW = Date.parse('2026-12-11T15:42:07Z')

const OFF = {
  zeroGamma: false,
  majors: false,
  vwap: false,
  openingRange: false,
  previousDay: false,
  premarketRange: false,
  lines: false,
  walls: false,
  wallsGone: false,
  rvol: false,
}

describe('what a voice says of an alert', () => {
  it("is a crossing with its levels' names in words and no time", () => {
    const levels = [
      { key: 'vwap', name: 'VWAP', price: 597.1 },
      { key: 'pdl', name: 'PDL', price: 597.08 },
    ]
    expect(crossingSpeech({ symbol: 'SPY', direction: 'below', levels })).toBe(
      'SPY crossed below V WAP, 597.10, and previous day low, 597.08',
    )
    expect(crossingSpeech({ symbol: 'SPY', direction: 'above', levels: [line(598.4)] })).toBe(
      'SPY crossed above line, 598.40',
    )
  })

  it('is a wall with its size in words', () => {
    expect(wallSpeech({ symbol: 'SPY', side: 'bid', price: 600, size: 12_000 })).toBe(
      'SPY new bid wall at 600.00, 12 thousand',
    )
    expect(wallSpeech({ symbol: 'SPY', side: 'ask', price: 601, size: 1_200_000, gone: true })).toBe(
      'SPY ask wall gone at 601.00, 1.2 million',
    )
  })

  it('is an RVOL with its interval in words', () => {
    expect(rvolSpeech('SPY', 2.4, '5m')).toBe('SPY relative volume 2.4 times, 5 minutes')
  })
})

describe('crossingText', () => {
  it('says the ticker, the way, each level with its price and the time in ET', () => {
    expect(crossingText({ symbol: 'SPY', direction: 'above', levels: [line(598.4)] }, NOW)).toBe(
      'SPY crossed above line 598.40 · 10:42:07 ET',
    )
    const levels = [
      { key: 'vwap', name: 'VWAP', price: 597.1 },
      { key: 'pdl', name: 'PDL', price: 597.08 },
    ]
    expect(crossingText({ symbol: 'SPY', direction: 'below', levels }, NOW)).toBe(
      'SPY crossed below VWAP 597.10, PDL 597.08 · 10:42:07 ET',
    )
  })

  it('keeps the decimals of a price under a dollar', () => {
    expect(crossingText({ symbol: 'ABC', direction: 'above', levels: [line(0.1234)] }, NOW)).toContain('line 0.1234 ·')
  })
})

describe('the switches', () => {
  it('are all off with nothing kept', () => {
    expect(alertPrefsOf(undefined)).toMatchObject(OFF)
    expect(alertPrefsOf({ lines: 'yes' })).toMatchObject(OFF)
    expect(alertPrefsOf({ version: 1, lines: true })).toMatchObject({ ...OFF, lines: true })
  })

  it('have the pre-market off unless it was turned on', () => {
    expect(alertPrefsOf(undefined).premarket).toBe(false)
    expect(alertPrefsOf({ premarket: true }).premarket).toBe(true)
  })

  it('have the sound on unless it was turned off', () => {
    expect(alertPrefsOf(undefined).sound).toBe(true)
    expect(alertPrefsOf({ version: 1, lines: true }).sound).toBe(true)
    expect(alertPrefsOf({ version: 1, sound: false }).sound).toBe(false)
  })

  it('sound a beep unless another tone was chosen', () => {
    expect(alertPrefsOf(undefined).tone).toBe('beep')
    expect(alertPrefsOf({ version: 1, tone: 'horn' }).tone).toBe('beep')
    expect(alertPrefsOf({ version: 1, tone: 'chime' }).tone).toBe('chime')
  })

  it('have the system notification off unless it was turned on', () => {
    expect(alertPrefsOf(undefined).notify).toBe(false)
    expect(alertPrefsOf({ version: 1, notify: 1 }).notify).toBe(false)
    expect(alertPrefsOf({ version: 1, notify: true }).notify).toBe(true)
  })

  it('are not spoken unless it was turned on, by the automatic voice', () => {
    expect(alertPrefsOf(undefined).speak).toBe(false)
    expect(alertPrefsOf({ version: 1, speak: 'yes', voice: 3 })).toMatchObject({ speak: false })
    expect(alertPrefsOf({ version: 1, voice: 3 }).voice).toBeUndefined()
    expect(alertPrefsOf({ version: 1, speak: true, voice: 'Daniel' })).toMatchObject({ speak: true, voice: 'Daniel' })
  })

  it('are kept under alerts', () => {
    const data: Record<string, string> = {}
    stubStorage(data)
    saveAlertPrefs({ ...OFF, lines: true, premarket: true, sound: false, tone: 'bell', notify: true, speak: true, voice: 'Daniel' })
    expect(loadAlertPrefs()).toEqual({ ...OFF, lines: true, premarket: true, sound: false, tone: 'bell', notify: true, speak: true, voice: 'Daniel' })
    expect(JSON.parse(data['trade-gamma.alerts'])).toEqual({ version: 1, ...OFF, lines: true, premarket: true, sound: false, tone: 'bell', notify: true, speak: true, voice: 'Daniel' })
  })
})

describe('alertLevels', () => {
  const drawings = [
    { id: 'x', kind: 'hline', price: 600 } as const,
    { id: 'y', kind: 'trend', points: [{ time: 0, price: 1 }, { time: 1, price: 2 }] as [never, never] } as const,
  ]

  it('has a level for each horizontal line with its switch on', () => {
    expect(alertLevels({ ...OFF, lines: true }, { drawings })).toEqual([{ key: 'hline:x', name: 'line', price: 600 }])
  })

  it('has none with it off, or with no drawings loaded', () => {
    expect(alertLevels(OFF, { drawings })).toEqual([])
    expect(alertLevels({ ...OFF, lines: true }, { drawings: undefined })).toEqual([])
  })
})

describe('the GEX levels', () => {
  const metric = (zero_gamma: number | null, ...majors: [number | null, number | null][]) => ({
    zero_gamma,
    majors: majors.map(([positive, negative], dte) => ({ dte, positive, negative })),
  })
  const profile = { metrics: { VOL: metric(598.42, [600, 595], [610, 590]), OI: metric(597, [605, 585]) } }
  const levels = (on: object, which: 'VOL' | 'OI' = 'VOL', of = profile) =>
    alertLevels({ ...OFF, ...on }, { drawings: undefined, gex: { metric: which, profile: of } })

  it('are the zero gamma of the metric', () => {
    expect(levels({ zeroGamma: true })).toEqual([{ key: 'zg:VOL', name: 'ZG VOL', price: 598.42 }])
    expect(levels({ zeroGamma: true }, 'OI')).toEqual([{ key: 'zg:OI', name: 'ZG OI', price: 597 }])
  })

  it('are with composite bars the majors of both metrics, and no zero gamma', () => {
    const levels = alertLevels(
      { ...OFF, zeroGamma: true, majors: true },
      { drawings: undefined, gex: { metric: 'VOL', composite: true, profile } },
    )
    expect(levels.map((level) => [level.name, level.price])).toEqual([
      ['VOL+', 600],
      ['VOL−', 595],
      ['OI+', 605],
      ['OI−', 585],
    ])
  })

  it('are the majors of the 1st expiration of the metric', () => {
    expect(levels({ majors: true })).toEqual([
      { key: 'major:VOL+', name: 'VOL+', price: 600 },
      { key: 'major:VOL−', name: 'VOL−', price: 595 },
    ])
    expect(levels({ majors: true }, 'OI').map((level) => level.name)).toEqual(['OI+', 'OI−'])
  })

  it('leave out what the profile has none of', () => {
    const empty = { metrics: { VOL: metric(null, [null, 595]), OI: metric(null) } }
    expect(levels({ zeroGamma: true, majors: true }, 'VOL', empty).map((level) => level.name)).toEqual(['VOL−'])
    expect(levels({ zeroGamma: true, majors: true }, 'OI', empty)).toEqual([])
  })

  it('are none without a profile', () => {
    expect(alertLevels({ ...OFF, zeroGamma: true, majors: true }, { drawings: undefined, gex: null })).toEqual([])
  })

  it('moved by a new cycle over a still price, alert nothing', () => {
    const watch = new Crossings()
    const after = { metrics: { ...profile.metrics, VOL: metric(599.5) } }
    watch.price('SPY', 599, levels({ zeroGamma: true }), 0)
    // The zero gamma went from 598.42, under the price, to 599.5, over it
    expect(watch.price('SPY', 599.01, levels({ zeroGamma: true }, 'VOL', after), 1000)).toBeNull()
    expect(watch.price('SPY', 600, levels({ zeroGamma: true }, 'VOL', after), 2000)?.direction).toBe('above')
  })
})

describe('the GEX the levels come from', () => {
  const metrics = {} as never
  const of = (session_date: string) => ({ session_date, metrics })
  const loaded = { ...NOTHING_LOADED, gex: ['SPY'] }
  const SPY_5M = { symbol: 'SPY', interval: '5m' as const }

  it('is the live profile with the source chart metric', () => {
    const profile = of('2026-12-11')
    expect(alertGex(SPY_5M, profile, 'OI', '2026-12-11', NOTHING_LOADED)).toEqual({ metric: 'OI', profile })
  })

  it('is none without a profile, or with one the chart does not draw: an old one with no GEX loaded', () => {
    expect(alertGex(SPY_5M, null, 'VOL', '2026-12-11', loaded)).toBeNull()
    expect(alertGex(SPY_5M, of('2026-12-10'), 'VOL', '2026-12-11', NOTHING_LOADED)).toBeNull()
    expect(alertGex(SPY_5M, of('2026-12-10'), 'VOL', '2026-12-11', loaded)).not.toBeNull()
  })

  it('is none on a daily source chart, which draws no GEX', () => {
    const daily = { symbol: 'SPY', interval: '1d' as const }
    expect(alertGex(daily, of('2026-12-11'), 'VOL', '2026-12-11', loaded)).toBeNull()
  })
})

// A candle at an ET time of December (UTC-5), its high, low and close, and 100 shares
const candle = (day: number, clock: string, high: number, low: number, close: number): Candle => ({
  time: Date.parse(`2026-12-${day}T${clock}:00-05:00`) / 1000,
  open: close,
  high,
  low,
  close,
  volume: 100,
})
// Yesterday's, 590 to 596, and today's first 20 minutes in 5m candles
const YESTERDAY = [candle(10, '09:30', 596, 592, 594), candle(10, '09:35', 595, 590, 593)]
const TODAY = [
  candle(11, '09:30', 599, 596, 597.5),
  candle(11, '09:35', 600, 597, 598),
  candle(11, '09:40', 599, 598, 598.5),
  candle(11, '09:45', 601, 599, 600),
]
const CANDLES = [...YESTERDAY, ...TODAY]

describe('the levels of the candles', () => {
  const of = (on: object, candles = CANDLES, interval: Interval = '5m', orMinutes: OrMinutes = 15) =>
    candleLevels({ ...OFF, ...on }, { candles, interval, orMinutes }, NOW)

  it('are the VWAP as of the last candle', () => {
    // The mean of today's typical prices, all of the same volume: 597.5, 598.333, 598.5 and 600
    const [vwap] = of({ vwap: true })
    expect(vwap).toMatchObject({ key: 'vwap', name: 'VWAP' })
    expect(vwap.price).toBeCloseTo(598.5833, 3)
  })

  it('are the opening range of the minutes chosen', () => {
    expect(of({ openingRange: true })).toEqual([
      { key: 'orh:15', name: 'ORH', price: 600 },
      { key: 'orl:15', name: 'ORL', price: 596 },
    ])
    expect(of({ openingRange: true }, CANDLES, '5m', 5)).toEqual([
      { key: 'orh:5', name: 'ORH', price: 599 },
      { key: 'orl:5', name: 'ORL', price: 596 },
    ])
  })

  it('are the high and the low of the day before', () => {
    expect(of({ previousDay: true })).toEqual([
      { key: 'pdh', name: 'PDH', price: 596 },
      { key: 'pdl', name: 'PDL', price: 590 },
    ])
  })

  it("are the high and the low of today's pre-market, from the open", () => {
    const early = { ...candle(11, '09:25', 599.5, 595, 596.5), premarket: true }
    const candles = [...CANDLES, early].sort((a, b) => a.time - b.time)
    expect(of({ premarketRange: true }, candles)).toEqual([
      { key: 'pmh', name: 'PMH', price: 599.5 },
      { key: 'pml', name: 'PML', price: 595 },
    ])
    // Before 9:30 they still move with the price
    const before = Date.parse('2026-12-11T14:29:00Z')
    expect(candleLevels({ ...OFF, premarketRange: true }, { candles: [early], interval: '5m', orMinutes: 15 }, before)).toEqual([])
  })

  it('group the candles by the session they carry: one of 20:00 ET the day before is of today', () => {
    // Of today's Globex session (spec 71), so in today's VWAP and not in the day before's high and low
    const evening = { ...candle(10, '20:00', 650, 550, 600), session: '2026-12-11' }
    const candles = [...YESTERDAY, evening, ...TODAY]
    const [vwap] = of({ vwap: true }, candles)
    // The mean of the typical prices 600, 597.5, 598.333, 598.5 and 600
    expect(vwap.price).toBeCloseTo(598.8667, 3)
    expect(of({ previousDay: true }, candles)).toEqual([
      { key: 'pdh', name: 'PDH', price: 596 },
      { key: 'pdl', name: 'PDL', price: 590 },
    ])
  })

  it('are none with their switches off', () => {
    expect(of({ lines: true })).toEqual([])
  })

  it('are none that the interval cannot draw', () => {
    const all = { vwap: true, openingRange: true, previousDay: true }
    expect(of(all, CANDLES, '1d')).toEqual([])
    // 15 minutes don't divide into 1h candles
    expect(of({ openingRange: true }, CANDLES, '1h')).toEqual([])
  })

  it('are no VWAP for an index, whose candles have no volume', () => {
    const index = CANDLES.map((c) => ({ ...c, volume: null }))
    expect(of({ vwap: true }, index)).toEqual([])
  })

  it('are no opening range while its window forms', () => {
    expect(of({ openingRange: true }, CANDLES.slice(0, -1))).toEqual([])
  })

  it('are none of an earlier day, before today has candles', () => {
    expect(of({ vwap: true, openingRange: true, previousDay: true }, YESTERDAY)).toEqual([])
    // Today's pre-market alone: yesterday's opening range is not today's
    const premarket = { ...candle(11, '09:25', 597, 596, 596.5), premarket: true }
    const week = [...TODAY.map((c) => ({ ...c, time: c.time - 86_400 })), premarket]
    expect(of({ openingRange: true }, week)).toEqual([])
  })
})

describe('the levels of the candles, tick after tick', () => {
  const on = { ...OFF, previousDay: true }
  const source = { index: 0, symbol: 'SPY', interval: '5m' as Interval }
  const pdh = (levels: AlertLevel[]) => levels.find((level) => level.key === 'pdh')?.price
  // Yesterday's high is what the candles given say
  const high = (price: number) => vi.fn(() => [candle(10, '09:30', price, 590, 594), ...TODAY])

  it('are worked out at most once a second', () => {
    const levels = new CandleLevels()
    expect(pdh(levels.of(on, source, 15, high(596), NOW))).toBe(596)
    const candles = high(597)
    expect(pdh(levels.of(on, source, 15, candles, NOW + 999))).toBe(596)
    expect(candles).not.toHaveBeenCalled()
    expect(pdh(levels.of(on, source, 15, candles, NOW + 1000))).toBe(597)
  })

  it('are worked out at once for another source chart, range or switches', () => {
    const levels = new CandleLevels()
    levels.of(on, source, 15, high(596), NOW)
    expect(pdh(levels.of(on, { ...source, index: 1 }, 15, high(597), NOW + 1))).toBe(597)
    expect(pdh(levels.of(on, { ...source, index: 1, interval: '1m' }, 15, high(598), NOW + 2))).toBe(598)
    expect(pdh(levels.of(on, { ...source, index: 1, interval: '1m' }, 5, high(599), NOW + 3))).toBe(599)
    const more = levels.of({ ...on, vwap: true }, { ...source, index: 1, interval: '1m' }, 5, high(600), NOW + 4)
    expect(more.map((level) => level.name)).toEqual(['VWAP', 'PDH', 'PDL'])
  })

  it('are of each ticker', () => {
    const levels = new CandleLevels()
    levels.of(on, source, 15, high(596), NOW)
    expect(pdh(levels.of(on, { ...source, symbol: 'QQQ' }, 15, high(597), NOW + 1))).toBe(597)
  })

  it('ask for no candles with their switches off', () => {
    const candles = high(596)
    expect(new CandleLevels().of({ ...OFF, lines: true }, source, 15, candles, NOW)).toEqual([])
    expect(candles).not.toHaveBeenCalled()
  })
})

describe('watchedCharts', () => {
  const live: ShownChart = {
    shownSymbol: 'SPY',
    loaded: { interval: '5m', session: null },
    session: '2026-12-11',
    latestSession: '2026-12-11',
    profileLabel: '',
  }

  it('are those showing a ticker live, with their place and interval', () => {
    expect(watchedCharts([live, { ...live, shownSymbol: 'QQQ' }])).toEqual([
      { index: 0, symbol: 'SPY', interval: '5m' },
      { index: 1, symbol: 'QQQ', interval: '5m' },
    ])
  })

  it('leave out a chart in a past session or profile, a contract, an empty one or one loading', () => {
    expect(
      watchedCharts([
        undefined,
        { ...live, session: '2026-12-10', loaded: { interval: '5m', session: '2026-12-10' } },
        { ...live, session: '2026-12-10' },
        { ...live, profileLabel: '10:15' },
        // A contract's chart, an empty one and one loading another ticker show none
        { ...live, shownSymbol: null, loaded: null },
        { ...live, shownSymbol: null },
      ]),
    ).toEqual([])
  })
})

describe('the source chart', () => {
  const chart = (index: number, interval: '1m' | '5m' | '1h' | '1d', symbol = 'SPY') => ({ index, symbol, interval })

  it('is the one of the ticker with the shortest interval', () => {
    const charts = [chart(0, '1d'), chart(1, '1h'), chart(2, '5m'), chart(3, '1m', 'QQQ')]
    expect(sourceChart(charts, 'SPY')).toEqual(chart(2, '5m'))
  })

  it('is the first in the layout among those with it', () => {
    expect(sourceChart([chart(2, '5m'), chart(1, '5m')], 'SPY')).toEqual(chart(1, '5m'))
  })

  it('is none for a ticker no chart watches', () => {
    expect(sourceChart([chart(0, '5m')], 'QQQ')).toBeUndefined()
  })
})

describe('alerting', () => {
  it('is with IB connected in the regular session', () => {
    expect(alerting('active', NOW, null)).toBe(true)
    expect(alerting('ib-disconnected', NOW, null)).toBe(false)
    expect(alerting('no-backend', NOW, null)).toBe(false)
    expect(alerting(null, NOW, null)).toBe(false)
    expect(alerting('active', Date.parse('2026-12-11T14:29:00Z'), null)).toBe(false)
    expect(alerting('active', Date.parse('2026-12-11T21:00:00Z'), null)).toBe(false)
  })

  it('goes by IB hours when known', () => {
    // A half day closing at 13:00 ET
    const open = Date.parse('2026-12-11T14:30:00Z') / 1000
    const close = Date.parse('2026-12-11T18:00:00Z') / 1000
    const hours = { regular: [{ start: open, end: close }], extended: [] }
    expect(alerting('active', NOW, hours)).toBe(true)
    expect(alerting('active', Date.parse('2026-12-11T18:30:00Z'), hours)).toBe(false)
  })
})

describe('alerting in the pre-market', () => {
  // 8:00 ET of a Friday, and a candle of that time
  const EARLY = Date.parse('2026-12-11T13:00:00Z')
  const early = { time: EARLY / 1000 - 300, open: 600, high: 600, low: 600, close: 600, volume: 1, premarket: true }

  it('is only for a ticker that asks for it', () => {
    expect(alerting('active', EARLY, null)).toBe(false)
    expect(alerting('active', EARLY, null, () => false)).toBe(false)
    expect(alerting('active', EARLY, null, () => true)).toBe(true)
    expect(alerting('ib-disconnected', EARLY, null, () => true)).toBe(false)
  })

  it('is not after the close nor at night', () => {
    expect(alerting('active', Date.parse('2026-12-11T22:00:00Z'), null, () => true)).toBe(false)
    expect(alerting('active', Date.parse('2026-12-11T07:00:00Z'), null, () => true)).toBe(false)
  })

  it('asks for the candles only in the pre-market', () => {
    const shows = vi.fn(() => true)
    alerting('active', NOW, null, shows)
    expect(shows).not.toHaveBeenCalled()
  })

  it('is shown by a chart whose last candle is of today\'s pre-market', () => {
    expect(showsPremarket([early], EARLY)).toBe(true)
    expect(showsPremarket([], EARLY)).toBe(false)
    expect(showsPremarket([{ ...early, premarket: false }], EARLY)).toBe(false)
    expect(showsPremarket([{ ...early, time: early.time - 86_400 }], EARLY)).toBe(false)
  })
})

describe('forgetting a ticker', () => {
  it('takes its baseline again and leaves the others', () => {
    const watch = new Crossings()
    watch.price('SPY', 599, [line(600)], 0)
    watch.price('QQQ', 599, [line(600)], 0)
    watch.forget('SPY')
    expect(watch.price('SPY', 601, [line(600)], 1000)).toBeNull()
    expect(watch.price('QQQ', 601, [line(600)], 1000)).not.toBeNull()
  })
})

const line = (price: number, key = 'a'): AlertLevel => ({ key, name: 'line', price })

// Prices of one ticker, a second apart, over the same levels: what each alerted
function run(prices: number[], levels: AlertLevel[], watch = new Crossings()) {
  return prices.map((price, i) => watch.price('SPY', price, levels, i * 1000))
}

describe('a crossing', () => {
  it('alerts when the price goes from one side of a level to the other', () => {
    const [first, second, third] = run([599, 601, 601.5], [line(600)])
    expect(first).toBeNull()
    expect(second).toEqual({ symbol: 'SPY', direction: 'above', levels: [line(600)] })
    expect(third).toBeNull()
  })

  it('does not count touching the level without passing it', () => {
    expect(run([599, 600, 599], [line(600)])).toEqual([null, null, null])
  })

  it('counts passing it through a price on it', () => {
    expect(run([601, 600, 599], [line(600)])[2]?.direction).toBe('below')
  })

  it('takes no side from a first price on the level', () => {
    expect(run([600, 601], [line(600)])).toEqual([null, null])
  })
})

describe('a level that moves or appears', () => {
  it('does not alert for moving across a still price, and crosses from its new side', () => {
    const watch = new Crossings()
    watch.price('SPY', 599, [line(600)], 0)
    // Dragged under the price: the next price, on that side already, says nothing
    expect(watch.price('SPY', 599.01, [line(598)], 1000)).toBeNull()
    expect(watch.price('SPY', 597, [line(598)], 2000)?.direction).toBe('below')
  })

  it('alerts when the price passes where the level has moved to', () => {
    const watch = new Crossings()
    watch.price('SPY', 599, [line(600)], 0)
    // The level moved to 599.5, still over the price, which then passes it
    expect(watch.price('SPY', 599.8, [line(599.5)], 1000)?.direction).toBe('above')
  })

  it('takes the side of a level that appears without alerting', () => {
    const watch = new Crossings()
    watch.price('SPY', 599, [], 0)
    expect(watch.price('SPY', 601, [line(600)], 1000)).toBeNull()
    expect(watch.price('SPY', 599, [line(600)], 2000)?.direction).toBe('below')
  })

  it('forgets a level that goes away', () => {
    const watch = new Crossings()
    watch.price('SPY', 599, [line(600)], 0)
    watch.price('SPY', 599, [], 1000)
    expect(watch.price('SPY', 601, [line(600)], 2000)).toBeNull()
  })
})

describe('the levels passed by one price', () => {
  it('are one alert, in the order the price passed them', () => {
    const levels = [line(597.08, 'low'), line(597.1, 'high')]
    expect(run([598, 597], levels)[1]?.levels.map((l) => l.key)).toEqual(['high', 'low'])
    expect(run([597, 598], levels)[1]?.levels.map((l) => l.key)).toEqual(['low', 'high'])
  })
})

describe('rearming', () => {
  const at = (watch: Crossings, price: number, seconds: number) =>
    watch.price('SPY', price, [line(600)], seconds * 1000)
  // Alerted at second 1
  const alerted = () => {
    const watch = new Crossings()
    at(watch, 599.9, 0)
    expect(at(watch, 600.1, 1)).not.toBeNull()
    return watch
  }

  it('waits for 60 s and for the price to have been 0.05% away', () => {
    const watch = alerted()
    at(watch, 600.3, 2) // 0.05% of 600
    expect(at(watch, 599.9, 30)).toBeNull()
    expect(at(watch, 600.1, 60)).toBeNull()
    expect(at(watch, 599.9, 61)?.direction).toBe('below')
  })

  it('stays quiet while the price has stayed near the level', () => {
    const watch = alerted()
    at(watch, 600.29, 40)
    at(watch, 599.71, 80)
    expect(at(watch, 600.1, 120)).toBeNull()
  })

  it('is of each level and ticker', () => {
    const watch = alerted()
    watch.price('QQQ', 599, [line(600)], 2000)
    expect(watch.price('QQQ', 601, [line(600)], 3000)).not.toBeNull()
  })
})

describe('taking sides again', () => {
  it('does not for a quiet ticker, however long since its last price', () => {
    const watch = new Crossings()
    watch.price('SPY', 599, [line(600)], NOW)
    // Prices are sent only as they change: ten minutes with none
    expect(watch.price('SPY', 601, [line(600)], NOW + 600_000)?.direction).toBe('above')
  })

  it('does so with the first price of another day: the opening gap is no crossing', () => {
    const watch = new Crossings()
    watch.price('SPY', 599, [line(600)], NOW)
    expect(watch.price('SPY', 601, [line(600)], NOW + 24 * 3600_000)).toBeNull()
  })

  it('does so after a reset', () => {
    const watch = new Crossings()
    watch.price('SPY', 599, [line(600)], 0)
    watch.reset()
    expect(watch.price('SPY', 601, [line(600)], 1000)).toBeNull()
  })

  it('does so for a ticker no longer watched', () => {
    const watch = new Crossings()
    watch.price('SPY', 599, [line(600)], 0)
    watch.price('QQQ', 599, [line(600)], 0)
    watch.keep(['QQQ'])
    expect(watch.price('SPY', 601, [line(600)], 1000)).toBeNull()
    expect(watch.price('QQQ', 601, [line(600)], 1000)).not.toBeNull()
  })
})

// A sample every 2 s of a book around 600 (or the middle given), where each
// ordinary level has 100 shares, plus the walls given: [price, from, to] in
// seconds, 1000 shares
type Held = { price: number; from?: number; to?: number; side?: 'bids' | 'asks' }
function book(seconds: number, ...held: Held[]): BookSample[] {
  return bookAround(600, seconds, ...held)
}
function bookAround(middle: number, seconds: number, ...held: Held[]): BookSample[] {
  const level = (cents: number): [number, number] => [(middle * 100 + cents) / 100, 100]
  return Array.from({ length: seconds / 2 + 1 }, (_, i) => {
    const time = i * 2
    const sample: BookSample = {
      time,
      bids: Array.from({ length: 50 }, (_, j) => level(-10 * j - 7)),
      asks: Array.from({ length: 49 }, (_, j) => level(10 * j + 7)),
    }
    for (const { price, from = 0, to = Infinity, side = 'bids' } of held) {
      if (time >= from && time <= to) sample[side].push([price, 1000])
    }
    return sample
  })
}

describe('WallChanges', () => {
  const RECORDED: BookSample[] = []
  const OPTIONS = { floor: 0.6, minSeconds: 60 }
  const look = (watch: WallChanges, samples: BookSample[], seconds = 0, more: { recorded?: BookSample[] } = {}) =>
    watch.look('SPY', { samples, recorded: RECORDED, options: OPTIONS, ...more }, NOW + seconds * 1000)

  it('alerts of a price that has a live wall and had none, with its side and size', () => {
    const watch = new WallChanges()
    expect(look(watch, book(100))).toEqual([])
    expect(look(watch, book(200, { price: 600, from: 120 }))).toEqual([
      { symbol: 'SPY', side: 'bid', price: 600, size: 1000 },
    ])
    expect(look(watch, book(202, { price: 600, from: 120 }))).toEqual([])
    expect(look(watch, book(300, { price: 600, from: 120 }, { price: 601, from: 220, side: 'asks' }))).toEqual([
      { symbol: 'SPY', side: 'ask', price: 601, size: 1000 },
    ])
  })
})

describe('WallChanges: a wall gone', () => {
  const RECORDED: BookSample[] = []
  const OPTIONS = { floor: 0.6, minSeconds: 60 }
  const look = (watch: WallChanges, samples: BookSample[], seconds = 0) =>
    watch.look('SPY', { samples, recorded: RECORDED, options: OPTIONS }, NOW + seconds * 1000)
  const HELD = { price: 597.55, to: 200 }

  it('alerts once it has been out of the book longer than a gap, with the size it had', () => {
    const watch = new WallChanges()
    look(watch, book(200, HELD))
    expect(look(watch, book(220, HELD))).toEqual([])
    expect(look(watch, book(222, HELD))).toEqual([{ symbol: 'SPY', side: 'bid', price: 597.55, size: 1000, gone: true }])
    expect(look(watch, book(224, HELD))).toEqual([])
  })

  it('not one at a price the book no longer reaches, until it does again', () => {
    const watch = new WallChanges()
    const wall = { price: 594.5, to: 200 }
    look(watch, book(200, wall))
    expect(look(watch, book(230, wall))).toEqual([])
    const back = book(232, wall)
    back.at(-1)!.bids.push([594, 100])
    expect(look(watch, back)).toHaveLength(1)
  })

  it('not the same price again within 5 minutes', () => {
    const watch = new WallChanges()
    const twice = [HELD, { price: 597.55, from: 240, to: 320 }]
    look(watch, book(200, ...twice))
    expect(look(watch, book(222, ...twice), 22)).toHaveLength(1)
    look(watch, book(310, ...twice), 110)
    expect(look(watch, book(342, ...twice), 142)).toEqual([])
  })

  it('says it is gone', () => {
    expect(wallText({ symbol: 'SPY', side: 'ask', price: 601, size: 12000, gone: true }, NOW)).toBe(
      'SPY ask wall gone 601.00 · 12k · 10:42:07 ET',
    )
  })
})

describe('WallChanges: a future', () => {
  it('never alerts of a wall, new or gone: a future has no walls (ADR 0030)', () => {
    const watch = new WallChanges()
    const recorded: BookSample[] = []
    const look = (symbol: string, samples: BookSample[], seconds: number) =>
      watch.look(symbol, { samples, recorded, options: { floor: 0.6, minSeconds: 60 } }, NOW + seconds * 1000)
    look('MNQ1!', book(100), 0)
    expect(look('MNQ1!', book(200, { price: 600, from: 120 }), 100)).toEqual([])
    expect(look('MNQ1!', book(300, { price: 600, from: 120, to: 200 }), 200)).toEqual([])
    // The same book is a wall of a stock
    look('SPY', book(100), 0)
    expect(look('SPY', book(200, { price: 600, from: 120 }), 100)).toHaveLength(1)
  })
})

describe('WallChanges: what is no new wall', () => {
  const RECORDED: BookSample[] = []
  const OPTIONS = { floor: 0.6, minSeconds: 60 }
  const WALL = { price: 600, from: 120 }
  const look = (watch: WallChanges, samples: BookSample[], seconds = 0, more: Partial<WallSource> = {}) =>
    watch.look('SPY', { samples, recorded: RECORDED, options: OPTIONS, ...more }, NOW + seconds * 1000)

  it('one already there when watching starts', () => {
    const watch = new WallChanges()
    expect(look(watch, book(100, { price: 600 }))).toEqual([])
    expect(look(watch, book(102, { price: 600 }))).toEqual([])
  })

  it('one in the book before there was a wall\'s time of samples', () => {
    const watch = new WallChanges()
    expect(look(watch, book(2, { price: 600 }))).toEqual([])
    expect(look(watch, book(60, { price: 600 }))).toEqual([])
  })

  it('one that comes with the recorded samples, or with other options', () => {
    const watch = new WallChanges()
    look(watch, book(200))
    expect(look(watch, book(200, WALL), 1, { recorded: [] })).toEqual([])
    look(watch, book(200), 2)
    expect(look(watch, book(200, WALL), 3, { options: { floor: 0.5, minSeconds: 60 } })).toEqual([])
  })

  it('the same price again within 5 minutes', () => {
    const watch = new WallChanges()
    look(watch, book(200))
    expect(look(watch, book(200, WALL))).toHaveLength(1)
    look(watch, book(202), 100)
    expect(look(watch, book(204, WALL), 299)).toEqual([])
    look(watch, book(206), 299)
    expect(look(watch, book(208, WALL), 300)).toHaveLength(1)
  })

  it('one there after a reset, or of a ticker no longer watched', () => {
    const watch = new WallChanges()
    look(watch, book(200))
    watch.reset()
    expect(look(watch, book(200, WALL))).toEqual([])
    watch.reset()
    look(watch, book(200))
    watch.keep(['QQQ'])
    expect(look(watch, book(200, WALL))).toEqual([])
  })

  // The samples of a book from one second to another
  const run = (from: number, to: number, ...held: Held[]) => book(to, ...held).slice(from / 2)

  it('one in the book when the samples come back after a gap', () => {
    const watch = new WallChanges()
    // A recording that ends, and the live samples a while later
    const before = run(0, 100)
    expect(look(watch, before)).toEqual([])
    const after = (to: number) => [...before, ...run(1900, to, { price: 600 })]
    expect(look(watch, after(1900), 1800)).toEqual([])
    expect(look(watch, after(1960), 1860)).toEqual([])
    expect(look(watch, after(1980), 1880)).toEqual([])
  })

  it('one in the book since a gap in the samples first looked at', () => {
    const watch = new WallChanges()
    const gapped = (to: number) => [...run(0, 100), ...run(1900, to, { price: 600 })]
    expect(look(watch, gapped(1902))).toEqual([])
    expect(look(watch, gapped(1962), 60)).toEqual([])
  })

  it('but one that appears once the samples after a gap last a wall\'s time', () => {
    const watch = new WallChanges()
    const gapped = (to: number) => [...run(0, 100), ...run(1900, to, { price: 600, from: 2000 })]
    look(watch, gapped(1902))
    expect(look(watch, gapped(1990), 88)).toEqual([])
    expect(look(watch, gapped(2060), 158)).toHaveLength(1)
  })

  it('one of another day', () => {
    const watch = new WallChanges()
    look(watch, book(200))
    expect(look(watch, book(200, WALL), 24 * 3600)).toEqual([])
  })
})

describe('WallChanges: only near the price', () => {
  const RECORDED: BookSample[] = []
  const OPTIONS = { floor: 0.6, minSeconds: 60 }
  const look = (watch: WallChanges, samples: BookSample[], seconds = 0) =>
    watch.look('SPY', { samples, recorded: RECORDED, options: OPTIONS }, NOW + seconds * 1000)

  it('alerts of a new wall within 1 % of the price, not of one farther', () => {
    const watch = new WallChanges()
    look(watch, book(200))
    const walls: Held[] = [
      { price: 594.5, from: 120 },
      { price: 593.5, from: 120 },
      { price: 605.5, from: 120, side: 'asks' },
      { price: 606.5, from: 120, side: 'asks' },
    ]
    expect(look(watch, book(200, ...walls)).map((wall) => wall.price)).toEqual([594.5, 605.5])
  })

  it('not of one gone farther than that', () => {
    const watch = new WallChanges()
    const wall = { price: 612, to: 200, side: 'asks' as const }
    look(watch, book(200, wall))
    const gone = book(230, wall)
    gone.at(-1)!.asks.push([613, 100])
    expect(look(watch, gone)).toEqual([])
  })

  it('does not call new a far one the price comes near, but says when it is gone', () => {
    const watch = new WallChanges()
    const wall = { price: 612, from: 120, to: 300, side: 'asks' as const }
    // Only of 612: the ordinary levels move with the price
    const of612 = (samples: BookSample[], seconds = 0) =>
      look(watch, samples, seconds).filter((found) => found.price === 612)
    look(watch, book(100))
    expect(of612(book(200, wall))).toEqual([])
    const near = [...book(200, wall), ...bookAround(608, 260, wall).slice(101)]
    expect(of612(near, 60)).toEqual([])
    const gone = [...near, ...bookAround(608, 330, wall).slice(131)]
    expect(of612(gone, 130)).toEqual([{ symbol: 'SPY', side: 'ask', price: 612, size: 1000, gone: true }])
  })
})

describe('wallText', () => {
  it('says the ticker, the side, the price, the size and the time in ET', () => {
    expect(wallText({ symbol: 'SPY', side: 'bid', price: 600, size: 12_000 }, NOW)).toBe(
      'SPY new bid wall 600.00 · 12k · 10:42:07 ET',
    )
  })
})

// 5m candles at 10:30, 10:35 and 10:40 ET: 100 shares in each of five earlier
// sessions, and today's with the volumes given
function rvolCandles(...today: number[]): Candle[] {
  const at = (day: string, minute: number, volume: number): Candle => ({
    time: Date.parse(`2026-12-${day}T15:${minute}:00Z`) / 1000,
    open: 600,
    high: 600,
    low: 600,
    close: 600,
    volume,
  })
  return [
    ...['04', '07', '08', '09', '10'].flatMap((day) => [at(day, 30, 100), at(day, 35, 100), at(day, 40, 100)]),
    ...today.map((volume, i) => at('11', 30 + 5 * i, volume)),
  ]
}

describe('RvolAlerts', () => {
  // seconds from 10:30:00 ET today
  const look = (watch: RvolAlerts, seconds: number, candles: Candle[], interval: Interval = '5m') =>
    watch.look('SPY', interval, () => candles, Date.parse('2026-12-11T15:30:00Z') + seconds * 1000)

  it('alerts once the candle in progress reaches 2x', () => {
    const watch = new RvolAlerts()
    expect(look(watch, 10, rvolCandles(50))).toBeNull()
    expect(look(watch, 100, rvolCandles(199))).toBeNull()
    expect(look(watch, 200, rvolCandles(240))).toBe(2.4)
    expect(look(watch, 250, rvolCandles(300))).toBeNull()
  })

  it('is quiet until a closed candle is below 2x', () => {
    const watch = new RvolAlerts()
    look(watch, 10, rvolCandles(50))
    look(watch, 200, rvolCandles(240))
    expect(look(watch, 400, rvolCandles(240, 250))).toBeNull()
    expect(look(watch, 700, rvolCandles(240, 150, 50))).toBeNull()
    expect(look(watch, 800, rvolCandles(240, 150, 220))).toBe(2.2)
  })

  it('says nothing of the candle already above when watching starts', () => {
    const watch = new RvolAlerts()
    expect(look(watch, 10, rvolCandles(240))).toBeNull()
    expect(look(watch, 200, rvolCandles(300))).toBeNull()
    expect(look(watch, 400, rvolCandles(300, 220))).toBe(2.2)
  })

  it('waits for the candle in progress to take its baseline', () => {
    const watch = new RvolAlerts()
    // Today's is not there yet
    expect(look(watch, 10, rvolCandles())).toBeNull()
    expect(look(watch, 20, rvolCandles(240))).toBeNull()
  })

  it('takes it again after a reset, with another interval or for a ticker no longer watched', () => {
    const after = (forget: (watch: RvolAlerts) => void) => {
      const watch = new RvolAlerts()
      look(watch, 10, rvolCandles(50))
      forget(watch)
      return look(watch, 20, rvolCandles(240))
    }
    expect(after(() => {})).toBe(2.4)
    expect(after((watch) => watch.reset())).toBeNull()
    expect(after((watch) => watch.keep([]))).toBeNull()
    expect(after((watch) => look(watch, 15, rvolCandles(50), '1m'))).toBeNull()
  })

  it('has none on daily candles', () => {
    const candles = vi.fn(() => rvolCandles(240))
    expect(new RvolAlerts().look('SPY', '1d', candles, NOW)).toBeNull()
    expect(candles).not.toHaveBeenCalled()
  })

  it('works it out at most once a second', () => {
    const watch = new RvolAlerts()
    look(watch, 10, rvolCandles(50))
    expect(look(watch, 10.5, rvolCandles(240))).toBeNull()
    expect(look(watch, 11, rvolCandles(240))).toBe(2.4)
  })
})

describe('rvolText', () => {
  it('says the ticker, the RVOL, the interval and the time in ET', () => {
    expect(rvolText('SPY', 2.4, '5m', NOW)).toBe('SPY RVOL 2.4× (5m) · 10:42:07 ET')
  })
})

describe('the wall and RVOL switches', () => {
  it('are off at first', () => {
    expect(alertPrefsOf(undefined)).toMatchObject({ walls: false, rvol: false })
  })
})

// A future's candles (spec 71) carry the session of the Globex day, which turns at 18:00 ET
describe("a future's alerts", () => {
  const night = (day: number, clock: string, session: number, high: number, low: number, close: number): Candle => ({
    ...candle(day, clock, high, low, close),
    session: `2026-12-${session}`,
    ...(clock < '09:30' || clock >= '16:00' ? { overnight: true } : {}),
  })
  // Monday the 14th's session: the Sunday evening, then the morning and the open
  const MONDAY = [
    night(13, '18:00', 14, 300, 290, 295),
    night(13, '18:30', 14, 305, 288, 300),
    night(14, '09:30', 14, 310, 298, 305),
    night(14, '09:35', 14, 312, 302, 308),
  ]
  const at = (iso: string) => Date.parse(iso)
  const of = (on: object, candles: readonly Candle[], now: number) =>
    candleLevels({ ...OFF, ...on }, { candles, interval: '5m', orMinutes: 15, future: true }, now)

  it('watch the overnight range after the regular open: ONH and ONL', () => {
    expect(of({ premarketRange: true }, MONDAY, at('2026-12-14T09:36:00-05:00'))).toEqual([
      { key: 'onh', name: 'ONH', price: 305 },
      { key: 'onl', name: 'ONL', price: 288 },
    ])
  })

  it('do not watch it before the regular open, nor from the 18:00 that begins the next session', () => {
    expect(of({ premarketRange: true }, MONDAY, at('2026-12-14T09:00:00-05:00'))).toEqual([])
    const tuesday = [...MONDAY, night(14, '18:00', 15, 320, 310, 315)]
    expect(of({ premarketRange: true }, tuesday, at('2026-12-14T18:05:00-05:00'))).toEqual([])
  })

  it('keep the levels of the session of now, which the evening before began', () => {
    // Monday 20:05 ET is of Tuesday's session: its VWAP, from candles dated Monday in ET
    const evening = [night(14, '18:00', 15, 320, 310, 315), night(14, '20:00', 15, 330, 320, 325)]
    const [vwap] = of({ vwap: true }, [...MONDAY, ...evening], at('2026-12-14T20:05:00-05:00'))
    expect(vwap).toMatchObject({ key: 'vwap', name: 'VWAP' })
    expect(vwap.price).toBeCloseTo(320, 3)
  })

  it('drop levels of a session before the one of now', () => {
    expect(of({ vwap: true }, MONDAY, at('2026-12-14T20:05:00-05:00'))).toEqual([])
  })

  it("show the overnight as the session's own: now's session, not its ET date", () => {
    const evening = [night(14, '20:00', 15, 330, 320, 325)]
    expect(showsPremarket(evening, at('2026-12-15T00:30:00-05:00'))).toBe(true)
    expect(showsPremarket(evening, at('2026-12-16T00:30:00-05:00'))).toBe(false)
  })

  it('say ONH and ONL aloud as the pre-market high and low are', () => {
    const levels = [{ key: 'onh', name: 'ONH', price: 305 }]
    expect(crossingSpeech({ symbol: 'MNQ1!', direction: 'above', levels })).toBe('MNQ1! crossed above overnight high, 305.00')
  })

  it('turn the day of a crossing at 18:00 ET, not at midnight', () => {
    const watch = new Crossings()
    const level = [line(300)]
    watch.price('MNQ1!', 299, level, at('2026-12-14T23:50:00-05:00'))
    // Across midnight, of the same session: the crossing counts
    const crossed = watch.price('MNQ1!', 301, level, at('2026-12-15T00:10:00-05:00'))
    expect(crossed).toEqual({ symbol: 'MNQ1!', direction: 'above', levels: level })
  })

  it('take the first price after 18:00 as a baseline: another session', () => {
    const watch = new Crossings()
    const level = [line(300)]
    watch.price('MNQ1!', 299, level, at('2026-12-14T17:30:00-05:00'))
    expect(watch.price('MNQ1!', 301, level, at('2026-12-14T18:01:00-05:00'))).toBeNull()
  })

  it("leave a stock's day at midnight", () => {
    const watch = new Crossings()
    const level = [line(300)]
    watch.price('SPY', 299, level, at('2026-12-14T23:50:00-05:00'))
    expect(watch.price('SPY', 301, level, at('2026-12-15T00:10:00-05:00'))).toBeNull()
  })
})
