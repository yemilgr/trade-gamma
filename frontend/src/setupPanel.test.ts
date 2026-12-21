import { describe, expect, it } from 'vitest'
import type { ShownChart } from './alerts.ts'
import type { Detection, Setup, Signal } from './detectors.ts'
import { cardsOf, replyCard } from './companion.ts'
import { detectorCharts, detectorContext, invalidatedCards, setupLines } from './setupPanel.ts'

const at = (time: string) => Date.parse(`2026-12-16T${time}:00-05:00`) / 1000

const chart = (symbol: string, interval: '1m' | '5m', session: string | null = null): ShownChart => ({
  shownSymbol: symbol,
  loaded: { interval, session },
  session: session ?? '2026-12-16',
  latestSession: '2026-12-16',
  profileLabel: '',
})

describe('detectorCharts', () => {
  const charts = [chart('QQQ', '5m'), chart('QQQ', '1m'), chart('SPY', '5m', '2026-12-15')]

  it('takes each ticker’s source chart among the live ones', () => {
    expect(detectorCharts(charts, false)).toEqual([{ index: 1, symbol: 'QQQ', interval: '1m' }])
  })

  it('takes them all in a replay, whose session is a past one', () => {
    expect(detectorCharts(charts, true).map(({ symbol }) => symbol)).toEqual(['QQQ', 'SPY'])
  })
})

describe('detectorContext', () => {
  const metric = { zero_gamma: 691, majors: [{ positive: 693, negative: null, dte: 0 }] }

  it('has the metric’s levels, the walls and the drawn lines', () => {
    const profile = { metrics: { VOL: metric, OI: { zero_gamma: 1, majors: [] } } }
    const drawings = [{ kind: 'hline' as const, id: 'a', price: 690 }]
    expect(detectorContext(profile, 'VOL', [688], drawings)).toEqual({
      metric: 'VOL',
      zeroGamma: 691,
      majorPositive: 693,
      majorNegative: null,
      walls: [688],
      lines: [690],
    })
    expect(detectorContext(null, 'VOL', [], undefined)).toEqual({ walls: [], lines: [] })
  })
})

describe('setupLines', () => {
  const level = { name: 'VOL−', price: 688 }
  const signal: Signal = {
    rule: 'E1',
    direction: 'long',
    level,
    time: at('10:00'),
    entry: 689.21,
    stop: 687.6451,
    target: 690.47,
    invalidation: { level: 688, side: 'below', label: '5m close below VOL− 688.00' },
    regime: 'G2',
    blocked: [],
  }
  const setup = (over: Partial<Setup>): Setup => ({
    key: 'E1',
    rule: 'E1',
    direction: 'long',
    state: 'armed',
    level,
    since: at('10:00'),
    time: at('10:00'),
    signal: null,
    ...over,
  })
  const lines = (setups: Setup[], missing: string[] = []) =>
    setupLines('SPY', { candles: [], signals: [], setups, regime: 'G2', missing } satisfies Detection)

  it('says each armed setup and what it waits for, under the regime', () => {
    expect(
      lines([
        setup({ rule: 'E3', since: at('10:05'), level: { name: 'VWAP', price: 690 } }),
        setup({}),
      ]),
    ).toEqual({
      symbol: 'SPY',
      regime: 'G2',
      lines: [
        'E1: touched VOL− 688.00 at 10:00, waiting for a close away',
        'E3: crossed VWAP at 10:05, waiting for the retest',
      ],
    })
  })

  it('says a confirmed one with its prices and a blocked one with why', () => {
    expect(lines([setup({ state: 'confirmed', signal })]).lines).toEqual([
      'E1: long at VOL− 688.00 confirmed at 10:00 · entry 689.21, stop 687.65, target 690.47',
    ])
    const blocked = { ...signal, blocked: ['N2: target 0.8R away'] }
    expect(lines([setup({ state: 'blocked', signal: blocked })]).lines).toEqual([
      'E1: long at VOL− 688.00 blocked at 10:00 · N2: target 0.8R away',
    ])
  })

  it('leaves out the invalidated and expired, and says what is missing', () => {
    expect(lines([setup({ state: 'invalidated' }), setup({ state: 'expired' })], ['E1: no GEX']).lines).toEqual([
      'No setups armed or confirmed',
      'E1: no GEX',
    ])
  })

  it('says what a chart of another interval needs', () => {
    expect(setupLines('SPY', null)).toEqual({
      symbol: 'SPY',
      regime: null,
      lines: ['Setups need a 1m, 2m or 5m chart'],
    })
  })
})

describe('invalidatedCards', () => {
  const candles = [{ time: at('10:00'), open: 100, high: 100.5, low: 98.5, close: 99, volume: 1 }]
  const said = (symbol: string, invalidation: Signal['invalidation'] | string | null) =>
    cardsOf(symbol, 100, at('10:00') * 1000, [
      { action: 'Open Long', entry: 100, stop: 99, target: 102, invalidation, rule: 'E1', confidence: 'low', why: 'x' },
    ])[0]
  const below = { level: 100, side: 'below', label: '5m close below 100' } as const

  it('says when each card’s invalidation held, on its ticker’s source chart', () => {
    const held = said('SPY', below)
    const others = [
      said('SPY', { ...below, side: 'above' }),
      said('SPY', 'a row’s words'),
      said('SPY', null),
      // On no chart
      said('QQQ', below),
      replyCard('SPY', 100, at('10:00') * 1000, 'Brief', 'x', {}),
    ]
    const found = invalidatedCards([held, ...others], [chart('SPY', '5m')], () => candles, at('11:00'))
    expect([...found]).toEqual([[held.id, at('10:05')]])
  })
})
