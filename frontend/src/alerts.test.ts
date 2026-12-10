import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  alertGex,
  alertPrefsOf,
  alerting,
  alertLevels,
  Crossings,
  crossingText,
  loadAlertPrefs,
  saveAlertPrefs,
  sourceChart,
  watchedCharts,
  type AlertLevel,
  type ShownChart,
} from './alerts.ts'
import { NOTHING_LOADED } from './loaded.ts'
import { stubStorage } from './prefsTestStorage.ts'

afterEach(() => vi.unstubAllGlobals())

// 10:42:07 ET on a Friday of December (UTC-5)
const NOW = Date.parse('2026-12-11T15:42:07Z')

const OFF = { zeroGamma: false, majors: false, lines: false }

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
    expect(alertPrefsOf(undefined)).toMatchObject(OFF)
    expect(alertPrefsOf({ lines: 'yes' })).toMatchObject(OFF)
    expect(alertPrefsOf({ version: 1, lines: true })).toMatchObject({ ...OFF, lines: true })
  })

  it('have the sound on unless it was turned off', () => {
    expect(alertPrefsOf(undefined).sound).toBe(true)
    expect(alertPrefsOf({ version: 1, lines: true }).sound).toBe(true)
    expect(alertPrefsOf({ version: 1, sound: false }).sound).toBe(false)
  })

  it('are kept under alerts', () => {
    const data: Record<string, string> = {}
    stubStorage(data)
    saveAlertPrefs({ ...OFF, lines: true, sound: false })
    expect(loadAlertPrefs()).toEqual({ ...OFF, lines: true, sound: false })
    expect(JSON.parse(data['trade-gamma.alerts'])).toEqual({ version: 1, ...OFF, lines: true, sound: false })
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

  it('is the live profile with the source chart metric', () => {
    const profile = of('2026-12-11')
    expect(alertGex('SPY', profile, 'OI', '2026-12-11', NOTHING_LOADED)).toEqual({ metric: 'OI', profile })
  })

  it('is none without a profile, or with one the chart does not draw: an old one with no GEX loaded', () => {
    expect(alertGex('SPY', null, 'VOL', '2026-12-11', loaded)).toBeNull()
    expect(alertGex('SPY', of('2026-12-10'), 'VOL', '2026-12-11', NOTHING_LOADED)).toBeNull()
    expect(alertGex('SPY', of('2026-12-10'), 'VOL', '2026-12-11', loaded)).not.toBeNull()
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
