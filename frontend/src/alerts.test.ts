import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  alertPrefsOf,
  alerting,
  alertLevels,
  Crossings,
  crossingText,
  loadAlertPrefs,
  saveAlertPrefs,
  watchedCharts,
  type AlertLevel,
  type ShownChart,
} from './alerts.ts'
import { stubStorage } from './prefsTestStorage.ts'

afterEach(() => vi.unstubAllGlobals())

// 10:42:07 ET on a Friday of December (UTC-5)
const NOW = Date.parse('2026-12-11T15:42:07Z')

describe('crossingText', () => {
  it('says the ticker, the way, each level with its price and the time in ET', () => {
    expect(crossingText({ symbol: 'SPY', direction: 'above', levels: [line(598.4)] }, NOW)).toBe(
      'SPY crossed above line 598.40 · 10:42:07',
    )
    const levels = [
      { key: 'vwap', name: 'VWAP', price: 597.1 },
      { key: 'pdl', name: 'PDL', price: 597.08 },
    ]
    expect(crossingText({ symbol: 'SPY', direction: 'below', levels }, NOW)).toBe(
      'SPY crossed below VWAP 597.10, PDL 597.08 · 10:42:07',
    )
  })

  it('keeps the decimals of a price under a dollar', () => {
    expect(crossingText({ symbol: 'ABC', direction: 'above', levels: [line(0.1234)] }, NOW)).toContain('line 0.1234 ·')
  })
})

describe('the switches', () => {
  it('are all off with nothing kept', () => {
    expect(alertPrefsOf(undefined)).toMatchObject({ lines: false })
    expect(alertPrefsOf({ lines: 'yes' })).toMatchObject({ lines: false })
    expect(alertPrefsOf({ version: 1, lines: true })).toMatchObject({ lines: true })
  })

  it('have the sound on unless it was turned off', () => {
    expect(alertPrefsOf(undefined).sound).toBe(true)
    expect(alertPrefsOf({ version: 1, lines: true }).sound).toBe(true)
    expect(alertPrefsOf({ version: 1, sound: false }).sound).toBe(false)
  })

  it('are kept under alerts', () => {
    const data: Record<string, string> = {}
    stubStorage(data)
    saveAlertPrefs({ lines: true, sound: false })
    expect(loadAlertPrefs()).toEqual({ lines: true, sound: false })
    expect(JSON.parse(data['trade-gamma.alerts'])).toEqual({ version: 1, lines: true, sound: false })
  })
})

describe('alertLevels', () => {
  const drawings = [
    { id: 'x', kind: 'hline', price: 600 } as const,
    { id: 'y', kind: 'trend', points: [{ time: 0, price: 1 }, { time: 1, price: 2 }] as [never, never] } as const,
  ]

  it('has a level for each horizontal line with its switch on', () => {
    expect(alertLevels({ lines: true }, { drawings })).toEqual([{ key: 'hline:x', name: 'line', price: 600 }])
  })

  it('has none with it off, or with no drawings loaded', () => {
    expect(alertLevels({ lines: false }, { drawings })).toEqual([])
    expect(alertLevels({ lines: true }, { drawings: undefined })).toEqual([])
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
  it('does so after 60 s with no price', () => {
    const watch = new Crossings()
    watch.price('SPY', 599, [line(600)], 0)
    expect(watch.price('SPY', 601, [line(600)], 60_001)).toBeNull()
    expect(watch.price('SPY', 599, [line(600)], 61_000)?.direction).toBe('below')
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
