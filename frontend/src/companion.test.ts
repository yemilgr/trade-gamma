import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  analyzeRefusal,
  buildBriefing,
  accountBriefing,
  callLog,
  cardsOf,
  clampCompanionWidth,
  daySummary,
  managementLine,
  earlierQuestions,
  loadCompanionPanel,
  newCardsToRead,
  panelLines,
  popupText,
  premarketRefusal,
  repeatText,
  replyCard,
  FRESH_MS,
  freshCards,
  spokenText,
  saveCompanionPanel,
  statusLines,
  todaysCards,
  withCards,
  withJournal,
  type BriefingSource,
  type CompanionCall,
  type JournalRow,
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
  daily: [],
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

  it("has today's pre-market high and low, before the open too, and says when there are none", () => {
    const early = { ...candle('2026-12-11T12:55:00Z', 598, 599, 597), premarket: true }
    const candles = [...CANDLES.slice(0, 2), early]
    const before = Date.parse('2026-12-11T13:00:00Z')
    const { levels } = buildBriefing(source({ candles }), before, { premarket: true })
    expect(levels).toMatchObject({ premarket_high: 599, premarket_low: 597 })
    const without = buildBriefing(source(), NOW)
    expect(without.levels).toMatchObject({ premarket_high: null, premarket_low: null })
    expect(without.missing).toContain('Pre-market high and low: not available')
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

  it("has the ATR of the ticker's daily candles before the session, a 2 point range each day", () => {
    const daily = Array.from({ length: 16 }, (_, n) => {
      const time = Date.parse('2026-11-11T14:30:00Z') / 1000 + n * 86400
      return { time, open: 600, high: 601, low: 599, close: 600, volume: 1000 }
    })
    const briefing = buildBriefing(source({ daily }), NOW)
    expect(briefing.levels.atr).toBe(2)
    expect(briefing.missing).not.toContain('ATR: needs 15 daily candles')
  })

  it('says what it lacks instead of leaving it out in silence', () => {
    const briefing = buildBriefing(source(), NOW)
    expect(briefing).toMatchObject({ gex: null, walls: null, rvol: { last_closed: null, forming: null } })
    expect(briefing.missing).toEqual([
      'GEX: not loaded',
      'Liquidity walls: not loaded',
      'RVOL of the last closed candle: not available',
      'Pre-market high and low: not available',
      'ATR: needs 15 daily candles',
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
      invalidation: null,
      confidence: 'low',
    })
  })

  it('says of each which holding it is about and how often it was repeated, the last said first', () => {
    const [close] = cardsOf('SPY', 600, NOW - 600_000, [{ ...wait('close'), id: 1, holding: 'SPY shares' }])
    const [entry] = cardsOf('SPY', 601, NOW - 300_000, [{ ...wait('entry'), id: 2 }])
    const repeated = cardsOf('SPY', 602, NOW, [
      { ...wait('close again'), id: 1, holding: 'SPY shares', times: 3, last_time: NOW, since: NOW - 600_000, price_then: 600 },
    ])
    const previous = withCards([entry, close], repeated)

    expect(buildBriefing(source({ previous }), NOW).previous_recommendations).toMatchObject([
      { why: 'close again', holding: 'SPY shares', repeated: 2, time: '10:32 ET' },
      { why: 'entry', holding: null, repeated: 0 },
    ])
  })
})

function wait(why: string): Recommendation {
  return {
    action: 'Wait',
    entry: null,
    stop: null,
    target: null,
    invalidation: null,
    rule: '',
    confidence: 'low',
    why,
  }
}

describe('the pre-market brief', () => {
  // 8:00 ET
  const EARLY = Date.parse('2026-12-11T13:00:00Z')
  const yesterday = CANDLES.slice(0, 2)
  const brief = { premarket: true }

  it("has the previous day's high, low and close with no candle of today", () => {
    const { levels } = buildBriefing(source({ candles: yesterday }), EARLY, brief)
    expect(levels).toMatchObject({ previous_day_high: 603, previous_day_low: 594, previous_close: 597 })
  })

  it("takes the earlier session's GEX, and says it is one", () => {
    const old = profile('2026-12-10T21:00:00Z', '2026-12-10')
    const briefing = buildBriefing(source({ candles: yesterday, profile: old }), EARLY, brief)
    expect(briefing.gex?.zero_gamma).toBe(598.4)
    expect(briefing.missing).toContain("GEX is the 2026-12-10 session's")
    expect(briefing.woken_by).toBe('the user asked (Pre-market brief)')
  })

  it('is asked for before the open', () => {
    const ready = { hasSource: true, status: 'active' as const, hours: null, now: EARLY }
    expect(premarketRefusal(ready)).toBeNull()
    expect(premarketRefusal({ ...ready, now: NOW })).toBe('The pre-market brief is for before the open')
    expect(premarketRefusal({ ...ready, hasSource: false })).toBe('The active chart shows no live ticker')
    expect(premarketRefusal({ ...ready, status: null })).toBe("IB isn't connected")
  })
})

describe('accountBriefing', () => {
  it('says there is no market data of a ticker on no chart', () => {
    expect(accountBriefing('SPY', NOW)).toEqual({
      symbol: 'SPY',
      price: null,
      time: '10:42 ET',
      woken_by: '',
      missing: ['Market data: none, SPY is on no live chart; judge from the holdings alone'],
      previous_recommendations: [],
    })
  })

  it("carries the ticker's earlier recommendations too", () => {
    const previous = cardsOf('SPY', 600, NOW, [wait('earlier')])
    expect(accountBriefing('SPY', NOW, previous).previous_recommendations.map((one) => one.why)).toEqual(['earlier'])
  })
})

describe('the questions', () => {
  it("carries the ticker's last 5 answered ones, the oldest first", () => {
    const cards = [1, 2, 3, 4, 5, 6, 7].map((i) =>
      replyCard(i === 2 ? 'QQQ' : 'SPY', 600, NOW + i, `question ${i}`, `answer ${i}`, { question: true }),
    )
    const brief = replyCard('SPY', 600, NOW + 8, 'Pre-market brief', 'plan', {})
    const asked = earlierQuestions([brief, ...cards.reverse()], 'SPY')
    expect(asked.map((one) => one.question)).toEqual([3, 4, 5, 6, 7].map((i) => `question ${i}`))
    expect(asked.at(-1)).toEqual({ question: 'question 7', answer: 'answer 7' })
  })

  it('are no recommendations to be reminded of', () => {
    const reply = replyCard('SPY', 600, NOW, 'Hold?', 'Yes', { question: true })
    expect(buildBriefing(source({ previous: [reply] }), NOW).previous_recommendations).toEqual([])
  })
})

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

describe('popupText', () => {
  const popped = (action: Recommendation['action'], prices: Partial<Recommendation> = {}, stale = false) =>
    popupText(cardsOf('SPY', 600, NOW, [{ ...wait('why'), rule: 'S1', ...prices, action }], { stale })[0])

  it("says what to do with a holding, at what price and by which rule", () => {
    expect(popped('Take partial', { target: 600.5 })).toBe('SPY: Take partial at 600.50 (S1) · 10:42:07 ET')
    expect(popped('Move stop', { stop: 598 })).toBe('SPY: Move stop to 598.00 (S1) · 10:42:07 ET')
    expect(popped('Close', { rule: '' })).toBe('SPY: Close · 10:42:07 ET')
  })

  it('says when it is over an old price', () => {
    expect(popped('Close', {}, true)).toBe('SPY: Close (S1) · 10:42:07 ET · stale')
  })

  it('is nothing for what is not about a holding', () => {
    for (const action of ['Wait', 'Open Long', 'Open Short'] as const) expect(popped(action)).toBeNull()
  })
})

const row = (id: number, extra: Partial<JournalRow> = {}): JournalRow => ({
  ...wait(`row ${id}`),
  id,
  symbol: 'SPY',
  time: NOW,
  price: 600,
  stale: false,
  account_only: false,
  first_touch: null,
  useful: null,
  management_60: null,
  management_atr: null,
  held_option: null,
  holding: null,
  times: 1,
  last_time: null,
  ...extra,
})

describe("the journal's rows", () => {
  it('are the cards again after a reload, the newest first', () => {
    const cards = withJournal([], [row(1, { time: NOW - 60_000 }), row(2, { account_only: true })])
    expect(cards.map((card) => card.symbol)).toEqual(['SPY', 'SPY'])
    expect(cards[0]).toMatchObject({ kind: 'recommendation', journalId: 2, why: 'row 2', accountOnly: true })
    expect(cards[1]).toMatchObject({ journalId: 1, time: NOW - 60_000 })
  })

  it('bring what is new of a card already shown, which stays as it was, and keep the replies', () => {
    const shown = cardsOf('SPY', 600, NOW + 5000, [{ ...wait('shown'), id: 7 }])
    const reply = replyCard('SPY', 600, NOW + 9000, 'Pre-market brief', 'plan', {})
    const cards = withJournal([reply, ...shown], [row(7, { useful: true, first_touch: 'target' })])
    expect(cards).toEqual([reply, { ...shown[0], useful: true, firstTouch: 'target' }])
    expect(withJournal(cards, [row(7)]).map((card) => card.id)).toEqual(cards.map((card) => card.id))
  })
})

describe('withCards', () => {
  it('puts what arrived on top, once, even if the journal was read first', () => {
    const read = withJournal([], [row(7)])
    const arrived = cardsOf('SPY', 600, NOW, [{ ...wait('row 7'), id: 7 }])
    expect(withCards(read, arrived)).toEqual(arrived)
  })
})

describe('a repeated recommendation', () => {
  const FIRST = NOW - 30 * 60_000
  const closed = { ...wait('Lost the VWAP.'), action: 'Close' as const, rule: 'S3', id: 7 }
  const shown = () => {
    const [first] = cardsOf('SPY', 600, FIRST, [closed])
    const [newer] = cardsOf('QQQ', 500, NOW - 60_000, [{ ...wait('other'), id: 8 }])
    return [newer, { ...first, useful: true, firstTouch: 'neither' as const }]
  }
  // As the backend answers the ninth time
  const answered = () =>
    cardsOf('SPY', 598, NOW, [
      { ...closed, why: 'Still below the VWAP.', times: 9, last_time: NOW, since: FIRST, price_then: 600 },
    ])

  it('updates its card where it is: a count, the last time and the last why', () => {
    const before = shown()
    expect(withCards(before, answered())).toEqual([
      before[0],
      { ...before[1], why: 'Still below the VWAP.', times: 9, lastTime: NOW },
    ])
  })

  it('is told apart by its count since the first time, and only from the second', () => {
    expect(repeatText(answered()[0])).toBe('×9 since 10:12')
    expect(repeatText(shown()[1])).toBeNull()
  })

  it('has its first time and price on a page that had not its card', () => {
    expect(withCards([], answered())[0]).toMatchObject({ time: FIRST, price: 600, times: 9, lastTime: NOW })
  })

  it('pops up nothing and reads nothing aloud', () => {
    const before = shown()
    const seen = new Set(before.map((card) => card.id))
    expect(popupText(answered()[0])).toBeNull()
    expect(newCardsToRead(withCards(before, answered()), seen, NOW)).toEqual([])
    expect(newCardsToRead(withCards([], answered()), new Set(), NOW)).toEqual([])
  })

  it("reaches another page's card with the journal, and an older read doesn't undo it", () => {
    const seen = row(7, { time: FIRST, why: 'Still below the VWAP.', times: 9, last_time: NOW })
    const cards = withJournal(shown(), [seen])
    expect(cards.find((card) => card.id === 'journal-7')).toMatchObject({
      why: 'Still below the VWAP.',
      times: 9,
      lastTime: NOW,
    })
    expect(withJournal(cards, [row(7, { time: FIRST })]).find((card) => card.id === 'journal-7')).toMatchObject({
      why: 'Still below the VWAP.',
      times: 9,
    })
  })
})

describe('panelLines', () => {
  const on = { on: true, asking: null, watching: ['QQQ', 'SPY'], symbol: 'QQQ' }

  it('says what it watches apart from what the buttons are about', () => {
    expect(panelLines(on)).toEqual(['Watching QQQ, SPY (9:30–16:00 ET)', 'Buttons and questions: QQQ'])
  })

  it('says when it has nothing to watch or to be asked about', () => {
    expect(panelLines({ ...on, watching: [], symbol: null })).toEqual([
      'Watching nothing: no live chart or holding',
      'The active chart shows no live ticker',
    ])
  })

  it('says what it is analyzing', () => {
    expect(panelLines({ ...on, asking: 'SPY' })).toEqual(['Watching QQQ, SPY (9:30–16:00 ET)', 'Analyzing SPY…'])
  })

  it('says nothing is asked while off', () => {
    expect(panelLines({ ...on, on: false })).toEqual(['Off: nothing is asked'])
  })
})

describe('daySummary', () => {
  it('counts the recommendations, what was touched first and the marks', () => {
    const rows = [
      row(1, { first_touch: 'target', useful: true }),
      row(2, { first_touch: 'target', useful: false }),
      row(3, { first_touch: 'stop', useful: true }),
      row(4, { first_touch: 'neither' }),
      row(5),
    ]
    const reply = replyCard('SPY', 600, NOW, 'Pre-market brief', 'plan', {})
    expect(daySummary(withJournal([reply], rows))).toEqual([
      'Today: 5 recommendations',
      '2 target · 1 stop · 1 neither',
      '2 useful · 1 not useful',
    ])
  })

  it('says both only when there is one', () => {
    expect(daySummary(withJournal([], [row(1, { first_touch: 'both' })]))).toEqual([
      'Today: 1 recommendation',
      '0 target · 0 stop · 0 neither · 1 both',
      '0 useful · 0 not useful',
    ])
  })

  it('adds up what the management saved or cost, what is in ATR apart', () => {
    const measured = (id: number, saved: number, atr = false) =>
      row(id, { action: 'Close', management_60: saved, management_atr: atr })
    const rows = [measured(1, 1.5), measured(2, -0.3), measured(3, 0.25, true), measured(4, 0), row(5)]
    expect(daySummary(withJournal([], rows)).at(-1)).toBe('Management: 4 · saved 1.2R · saved 0.25 ATR')
    expect(daySummary(withJournal([], [measured(1, -0.4, true)])).at(-1)).toBe('Management: 1 · cost 0.40 ATR')
  })

  it('is nothing with no recommendation', () => {
    expect(daySummary([])).toEqual([])
  })
})

describe('managementLine', () => {
  const line = (extra: Partial<JournalRow>) => {
    const [card] = withJournal([], [row(1, extra)])
    return card.kind === 'recommendation' ? managementLine(card) : undefined
  }

  it('says what closing or taking a partial saved or cost in the hour', () => {
    expect(line({ action: 'Close', management_60: 0.6, management_atr: false })).toBe('Close: saved 0.6R in 60 min')
    expect(line({ action: 'Take partial', management_60: -0.25, management_atr: false })).toBe(
      'Take partial: cost 0.3R in 60 min',
    )
  })

  it('says a stop moved saved or cost it, however long it was carried', () => {
    expect(line({ action: 'Move stop', management_60: -0.3, management_atr: false })).toBe('Move stop: cost 0.3R')
  })

  it('says it is in ATR where there was no stop', () => {
    expect(line({ action: 'Close', management_60: 0.025, management_atr: true })).toBe(
      'Close: saved 0.03 ATR in 60 min',
    )
  })

  it("stops at S4's hour of what is held when that comes first", () => {
    // 15:10 ET
    const time = Date.parse('2026-12-11T20:10:00Z')
    const measured = { action: 'Close', time, management_60: 1, management_atr: false } as const
    expect(line({ ...measured, held_option: true })).toBe('Close: saved 1.0R by 15:30')
    expect(line({ ...measured, held_option: false })).toBe('Close: saved 1.0R by 15:55')
  })

  it('gives shares their hour where an option would have been closed already', () => {
    // 14:40 ET: the hour ends before 15:55, not before 15:30
    const time = Date.parse('2026-12-11T19:40:00Z')
    const measured = { action: 'Close', time, management_60: 1, management_atr: false } as const
    expect(line({ ...measured, held_option: true })).toBe('Close: saved 1.0R by 15:30')
    expect(line({ ...measured, held_option: false })).toBe('Close: saved 1.0R in 60 min')
  })

  it('says it made no difference, and nothing while it is not measured', () => {
    expect(line({ action: 'Move stop', management_60: 0, management_atr: false })).toBe('Move stop: no difference')
    expect(line({ action: 'Close' })).toBeNull()
  })
})

describe('the panel, open or closed and how wide', () => {
  it('is kept, closed and 320 wide at first', () => {
    stubStorage({})
    expect(loadCompanionPanel()).toEqual({ open: false, width: 320 })
    saveCompanionPanel({ open: true, width: 450 })
    expect(loadCompanionPanel()).toEqual({ open: true, width: 450 })
  })

  it('reads new cards aloud only once turned on', () => {
    stubStorage({})
    expect(loadCompanionPanel().autoRead).toBeUndefined()
    saveCompanionPanel({ open: false, width: 320, autoRead: true })
    expect(loadCompanionPanel().autoRead).toBe(true)
  })

  it('picks the unseen, just arrived cards, oldest first', () => {
    const a = replyCard('SPY', 600, NOW - 2000, 'A', 'a', {})
    const b = replyCard('SPY', 600, NOW - 1000, 'B', 'b', {})
    const old = replyCard('SPY', 600, NOW - 60_000, 'Old', 'o', {})
    expect(newCardsToRead([b, a, old], new Set([old.id]), NOW).map((c) => c.id)).toEqual([a.id, b.id])
    expect(newCardsToRead([b, a, old], new Set(), NOW).map((c) => c.id)).toEqual([a.id, b.id])
    expect(newCardsToRead([b, a], new Set([a.id, b.id]), NOW)).toEqual([])
  })

  it('is at least 280 wide and at most 60 % of the window', () => {
    expect(clampCompanionWidth(100, 1400)).toBe(280)
    expect(clampCompanionWidth(2000, 1400)).toBe(840)
    expect(clampCompanionWidth(500.4, 1400)).toBe(500)
    // A window too narrow for the share still gets the least
    expect(clampCompanionWidth(500, 300)).toBe(280)
  })
})

describe('statusLines', () => {
  it("count the day's automatic calls and say what the subscription has used", () => {
    const usage = { five_hour: { percent: 39, resets_at: 1 }, seven_day: { percent: 30, resets_at: 2 } }
    expect(statusLines({ automatic_calls: 23, daily_calls: 60, usage })).toEqual([
      '23 / 60 automatic calls',
      'Used: 39% of 5 h · 30% of the week',
    ])
  })

  it('say nothing of a window not heard of', () => {
    expect(statusLines({ automatic_calls: 0, daily_calls: 60, usage: { five_hour: null, seven_day: null } })).toEqual([
      '0 / 60 automatic calls',
    ])
  })
})

describe('freshCards', () => {
  const at = (time: number, title: string) => replyCard('SPY', 600, time, title, '', {})

  it("is the newest card, until it's 30 s old", () => {
    const cards = [at(10_000, 'new'), at(5_000, 'old')]
    expect([...freshCards(cards, 10_000)]).toEqual([cards[0].id])
    expect([...freshCards(cards, 10_000 + FRESH_MS - 1)]).toEqual([cards[0].id])
    expect(freshCards(cards, 10_000 + FRESH_MS).size).toBe(0)
  })

  it('takes all those of one answer', () => {
    const cards = [at(10_000, 'one'), at(10_000, 'two'), at(5_000, 'old')]
    expect([...freshCards(cards, 11_000)]).toEqual([cards[0].id, cards[1].id])
  })

  it('is none with no card', () => {
    expect(freshCards([], 0).size).toBe(0)
  })
})

describe('spokenText', () => {
  it('reads a recommendation with its prices and what invalidates it', () => {
    const [card] = cardsOf('SPY', 600, 0, [
      {
        action: 'Open Long',
        entry: 600,
        stop: 598.5,
        target: null,
        invalidation: { level: 599, side: 'below', label: '5m close below 599' },
        rule: 'E2',
        confidence: 'medium',
        why: 'Bounce off the VWAP.',
      },
    ])
    expect(spokenText(card)).toBe(
      'SPY. Open Long. Entry 600.00. Stop 598.50. Bounce off the VWAP. Invalid if: 5m close below 599.',
    )
  })

  it('reads the words of a row from before the invalidation was data', () => {
    const [card] = cardsOf('SPY', 600, 0, [{ ...wait('Flat.'), invalidation: '5m close below 599' }])
    expect(spokenText(card)).toBe('SPY. Wait. Flat. Invalid if: 5m close below 599.')
  })

  it("reads a reply's text, with its title unless it was a question", () => {
    expect(spokenText(replyCard('SPY', 600, 0, 'Pre-market brief', 'Flat open.', {}))).toBe(
      'SPY. Pre-market brief. Flat open.',
    )
    expect(spokenText(replyCard('SPY', 600, 0, '¿Y ahora?', 'Wait.', { question: true, stale: true }))).toBe(
      'SPY. Wait. Stale.',
    )
  })
})

describe('the day\'s calls', () => {
  const call = (over: Partial<CompanionCall> = {}): CompanionCall => ({
    id: 1,
    time: NOW,
    symbol: 'QQQ',
    woken_by: 'QQQ crossed above VWAP 612.30',
    recommendations: 0,
    reason: 'no rule applies: price between levels',
    asked: false,
    in_words: false,
    error: null,
    repeated: [],
    ...over,
  })

  it('says how many there were, their cards and the silent ones', () => {
    const calls = [
      call({ id: 4, recommendations: 2 }),
      call({ id: 3, asked: true, in_words: true, reason: '' }),
      call({ id: 2 }),
      call({ id: 1 }),
    ]
    expect(callLog(calls)?.summary).toBe('4 calls · 3 cards · 2 silent')
    expect(callLog([call({ recommendations: 1 })])?.summary).toBe('1 call · 1 card · 0 silent')
  })

  it('counts no card for what only repeated one', () => {
    const calls = [call({ id: 2, recommendations: 2, repeated: [7] }), call({ id: 1, recommendations: 1, repeated: [7] })]
    expect(callLog(calls)?.summary).toBe('2 calls · 1 card · 1 silent')
  })

  it('lists each call with no card with its time, ticker, what woke it and why', () => {
    const calls = [call({ id: 3, recommendations: 1 }), call({ id: 2, symbol: 'SPY', time: NOW - 60_000 })]
    expect(callLog(calls)?.silent).toEqual([
      {
        id: 2,
        head: 'SPY · 10:41 ET',
        wokenBy: 'QQQ crossed above VWAP 612.30',
        reason: 'no rule applies: price between levels',
      },
    ])
  })

  it('says why a failed one has no card', () => {
    const failed = call({ reason: '', error: "You've hit your limit", asked: true, in_words: true })
    expect(callLog([failed])).toMatchObject({
      summary: '1 call · 0 cards · 1 silent',
      silent: [{ reason: "Failed: You've hit your limit" }],
    })
  })

  it('is nothing with no call', () => {
    expect(callLog([])).toBeNull()
  })
})
