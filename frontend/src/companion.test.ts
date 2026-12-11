import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  analyzeRefusal,
  buildBriefing,
  cardsOf,
  loadCompanionOpen,
  saveCompanionOpen,
  todaysCards,
  type BriefingSource,
  type Recommendation,
} from './companion.ts'
import { NOTHING_LOADED } from './loaded.ts'
import { stubStorage } from './prefsTestStorage.ts'
import type { Candle } from './types.ts'

afterEach(() => vi.unstubAllGlobals())

// 10:42:07 ET on a Friday of December (UTC-5)
const NOW = Date.parse('2026-12-11T15:42:07Z')

const candle = (iso: string, close: number, high = close + 1, low = close - 1, volume = 1000): Candle => ({
  time: Date.parse(iso) / 1000,
  open: close,
  high,
  low,
  close,
  volume,
})

// Yesterday's two last candles and today's from the open, every 5 minutes
const CANDLES: Candle[] = [
  candle('2026-12-10T20:50:00Z', 596, 603, 594),
  candle('2026-12-10T20:55:00Z', 597),
  // 9:30, 9:35, 9:40 and 9:45 ET
  candle('2026-12-11T14:30:00Z', 600, 602, 599),
  candle('2026-12-11T14:35:00Z', 600, 601, 598),
  candle('2026-12-11T14:40:00Z', 600, 601, 599),
  candle('2026-12-11T14:45:00Z', 600, 601, 599),
]

const source = (more: Partial<BriefingSource> = {}): BriefingSource => ({
  symbol: 'SPY',
  interval: '5m',
  candles: CANDLES,
  price: 600.4,
  orShown: false,
  orMinutes: 5,
  profile: null,
  metric: 'VOL',
  latestSession: '2026-12-11',
  loaded: NOTHING_LOADED,
  samples: null,
  wallOptions: { floor: 0.6, minSeconds: 60 },
  drawings: [],
  previous: [],
  ...more,
})

const profile = (ts: string, session_date = '2026-12-11') => ({
  ts,
  session_date,
  expirations: [{ expected_move: 3.9 }],
  metrics: {
    VOL: {
      zero_gamma: 598.4,
      majors: [{ dte: 0, positive: 602, negative: 595 }],
      net_gex: { total: 1.8e9 },
    },
    OI: { zero_gamma: null, majors: [], net_gex: { total: 0 } },
  },
})

describe('buildBriefing', () => {
  it('says the ticker, the price, the time in ET and the candles', () => {
    const briefing = buildBriefing(source(), NOW)
    expect(briefing).toMatchObject({ symbol: 'SPY', price: 600.4, time: '10:42 ET', interval: '5m' })
    expect(briefing.candles).toHaveLength(6)
    expect(briefing.candles.at(-1)).toBe('12-11 09:45,600,601,599,600,1000')
    expect(briefing.woken_by).toBe('the user asked (Analyze now)')
  })

  it('marks the candle still forming, which has not closed', () => {
    // 9:47 ET, inside the 9:45 candle
    const briefing = buildBriefing(source(), Date.parse('2026-12-11T14:47:00Z'))
    expect(briefing.candles.at(-1)).toBe('12-11 09:45,600,601,599,600,1000,forming')
    expect(briefing.candles.at(-2)).toBe('12-11 09:40,600,601,599,600,1000')
  })

  it("has the RVOL of the last closed candle apart from the forming one's", () => {
    // The 9:30 and 9:35 candles of six sessions of 1000 shares, then today's
    const day = (date: string, first: number, second: number) => [
      candle(`${date}T14:30:00Z`, 600, 601, 599, first),
      candle(`${date}T14:35:00Z`, 600, 601, 599, second),
    ]
    const candles = [
      ...['01', '02', '03', '04', '07'].flatMap((d) => day(`2026-12-${d}`, 1000, 1000)),
      ...day('2026-12-11', 2000, 100),
    ]
    // 9:36 ET: the 9:35 candle is forming
    const briefing = buildBriefing(source({ candles }), Date.parse('2026-12-11T14:36:00Z'))
    expect(briefing.rvol).toEqual({ last_closed: 2, forming: 0.1 })
  })

  it('says it when the price is the last candle close, not a live one', () => {
    expect(buildBriefing(source({ price: null }), NOW).missing).toContain(
      "Live price: none, the price is the last candle's close",
    )
  })

  it("says why there is no opening range of the candles' interval", () => {
    expect(buildBriefing(source({ interval: '2m' }), NOW).missing).toContain(
      "Opening range (15m): doesn't fit 2m candles",
    )
  })

  it('tells GEX not loaded from GEX of an earlier session and from a daily chart', () => {
    const old = profile('2026-12-10T21:00:00Z', '2026-12-10')
    expect(buildBriefing(source({ profile: old }), NOW).missing).toContain("GEX: only an earlier session's")
    const live = profile('2026-12-11T15:41:00Z')
    expect(buildBriefing(source({ profile: live, interval: '1d' }), NOW).missing).toContain(
      'GEX: not on a daily chart',
    )
  })

  it('says when the options give no expected move and there is no previous close', () => {
    const live = { ...profile('2026-12-11T15:41:00Z'), expirations: [{ expected_move: null }] }
    const briefing = buildBriefing(source({ profile: live, candles: CANDLES.slice(2) }), NOW)
    expect(briefing.missing).toContain('Expected move: not available')
    expect(briefing.missing).toContain('Previous close: not available')
  })

  it('keeps the last 60 candles', () => {
    const many = Array.from({ length: 70 }, (_, i) => candle('2026-12-11T14:30:00Z', i))
    expect(buildBriefing(source({ candles: many }), NOW).candles).toHaveLength(60)
  })

  it("takes the last candle's close with no live price", () => {
    expect(buildBriefing(source({ price: null }), NOW).price).toBe(600)
  })

  it('has the opening range of 15 minutes when the chart shows none', () => {
    const { levels } = buildBriefing(source(), NOW)
    expect(levels.opening_range).toEqual({ minutes: 15, high: 602, low: 598 })
  })

  it('has the opening range the chart shows', () => {
    const { levels } = buildBriefing(source({ orShown: true, orMinutes: 5 }), NOW)
    expect(levels.opening_range).toEqual({ minutes: 5, high: 602, low: 599 })
  })

  it("has the VWAP and the previous day's high, low and close", () => {
    const { levels } = buildBriefing(source(), NOW)
    expect(levels.vwap).toBe(600)
    expect(levels).toMatchObject({ previous_day_high: 603, previous_day_low: 594, previous_close: 597 })
  })

  it('has the GEX levels of the chart metric, the net GEX and the expected move', () => {
    const briefing = buildBriefing(source({ profile: profile('2026-12-11T15:41:00Z') }), NOW)
    expect(briefing.gex).toEqual({
      metric: 'VOL',
      zero_gamma: 598.4,
      major_positive: 602,
      major_negative: 595,
      net_gex: 1.8e9,
    })
    expect(briefing.levels.expected_move).toBe(3.9)
    expect(briefing.missing.join()).not.toContain('GEX')
  })

  it('says how old a GEX older than 5 minutes is', () => {
    const old = profile('2026-12-11T15:30:00Z')
    expect(buildBriefing(source({ profile: old }), NOW).missing).toContain('GEX is stale: 12 minutes old')
  })

  it('says what it lacks instead of leaving it out in silence', () => {
    const briefing = buildBriefing(source(), NOW)
    expect(briefing).toMatchObject({ gex: null, walls: null, rvol: { last_closed: null, forming: null } })
    expect(briefing.missing).toEqual([
      'GEX: not loaded',
      'Liquidity walls: not loaded',
      'RVOL of the last closed candle: not available',
      'ATR: needs 15 sessions',
      'Holdings: not included, so do not assume there are none',
    ])
  })

  it('has the walls alive in the book, with their side and how long they have been', () => {
    const now = NOW / 1000
    const samples = Array.from({ length: 61 }, (_, i) => ({
      time: now - 120 + i * 2,
      bids: [[599, 31000]] as [number, number][],
      asks: [[601, 100]] as [number, number][],
    }))
    const briefing = buildBriefing(source({ samples }), NOW)
    expect(briefing.walls).toEqual([{ side: 'bid', price: 599, size: 31000, minutes: 2 }])
  })

  it('takes no walls from samples that stopped', () => {
    const samples = [{ time: NOW / 1000 - 90, bids: [], asks: [] }]
    const briefing = buildBriefing(source({ samples }), NOW)
    expect(briefing.walls).toBeNull()
    expect(briefing.missing).toContain('Liquidity walls: stale, no book for 90 s')
  })

  it("has the ticker's horizontal lines and drawn positions", () => {
    const briefing = buildBriefing(
      source({
        drawings: [
          { id: 'a', kind: 'hline', price: 599.5 },
          { id: 'b', kind: 'long', entry: 600, stop: 598, target: 604, start: 1, end: 2 },
        ],
      }),
      NOW,
    )
    expect(briefing.horizontal_lines).toEqual([599.5])
    expect(briefing.drawn_positions).toEqual([{ kind: 'long', entry: 600, stop: 598, target: 604 }])
  })

  it("carries the ticker's last 5 recommendations, the newest first", () => {
    const previous = [1, 2, 3, 4, 5, 6, 7].flatMap((i) =>
      cardsOf(i === 2 ? 'QQQ' : 'SPY', 600 + i, NOW - (8 - i) * 60_000, [wait(`why ${i}`)]),
    )
    const briefing = buildBriefing(source({ previous: previous.reverse() }), NOW)
    expect(briefing.previous_recommendations.map((one) => one.why)).toEqual([
      'why 7',
      'why 6',
      'why 5',
      'why 4',
      'why 3',
    ])
    expect(briefing.previous_recommendations[0]).toMatchObject({
      time: '10:41 ET',
      price: 607,
      // What a later call needs to say the idea is invalidated
      invalidation: '',
      confidence: 'low',
    })
  })
})

function wait(why: string): Recommendation {
  return {
    action: 'Wait',
    entry: null,
    stop: null,
    target: null,
    invalidation: '',
    rule: '',
    confidence: 'low',
    why,
  }
}

describe('analyzeRefusal', () => {
  const ready = { hasSource: true, status: 'active' as const, hours: null, now: NOW }

  it('lets a live ticker be analyzed in the regular session', () => {
    expect(analyzeRefusal(ready)).toBeNull()
  })

  it('says why not otherwise', () => {
    expect(analyzeRefusal({ ...ready, hasSource: false })).toBe('The active chart shows no live ticker')
    expect(analyzeRefusal({ ...ready, status: null })).toBe("IB isn't connected")
    // 8:00 ET
    expect(analyzeRefusal({ ...ready, now: Date.parse('2026-12-11T13:00:00Z') })).toBe('The market is closed')
  })
})

describe('todaysCards', () => {
  it("keeps the ET day's", () => {
    const today = cardsOf('SPY', 600, NOW, [wait('a')])
    const yesterday = cardsOf('SPY', 600, NOW - 86_400_000, [wait('b')])
    expect(todaysCards([...today, ...yesterday], NOW)).toEqual(today)
  })

  it('gives each card its own id', () => {
    const cards = cardsOf('SPY', 600, NOW, [wait('a'), wait('b')])
    expect(new Set(cards.map((card) => card.id)).size).toBe(2)
  })
})

describe('the panel, open or closed', () => {
  it('is kept, closed at first', () => {
    stubStorage({})
    expect(loadCompanionOpen()).toBe(false)
    saveCompanionOpen(true)
    expect(loadCompanionOpen()).toBe(true)
  })
})
