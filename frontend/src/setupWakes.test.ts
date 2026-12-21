import { describe, expect, it } from 'vitest'
import type { RecommendationCard } from './companion.ts'
import type { Signal } from './detectors.ts'
import { setupWakes, unconfirmedEntry } from './setupWakes.ts'
import type { Candle } from './types.ts'

// 10:00 ET on a Friday of December
const TEN = Date.parse('2026-12-11T15:00:00Z') / 1000
const at = (minutes: number) => TEN + minutes * 60

const signal = (more: Partial<Signal> = {}): Signal => ({
  rule: 'E2',
  direction: 'long',
  level: { name: 'VWAP', price: 600 },
  time: at(6),
  entry: 600.5,
  stop: 599.5,
  target: 603,
  invalidation: { level: 'VWAP', side: 'below', label: '2m close below VWAP' },
  regime: 'G1',
  blocked: [],
  ...more,
})

// Quiet minutes from 10:00, the price between stop and target
const minutes = (count: number, more: Record<number, Partial<Candle>> = {}): Candle[] =>
  Array.from({ length: count }, (_, i) => ({ time: at(i), open: 601, high: 601.2, low: 600.6, close: 601, volume: 10, ...more[i] }))

const woken = (signals: Signal[], { candles = minutes(20), since = at(0), now = at(19) } = {}) =>
  setupWakes('SPY', { signals, candles: [] }, candles, '1m', since, now)

describe('setupWakes', () => {
  it('wakes with a confirmed setup and its prices', () => {
    expect(woken([signal()], { now: at(7) })).toEqual([
      {
        symbol: 'SPY',
        key: `setup:E2:long:VWAP:${at(6)}`,
        text: 'E2 long confirmed at 10:06 ET',
        once: true,
        setup: {
          rule: 'E2',
          direction: 'long',
          level: { name: 'VWAP', price: 600 },
          time: at(6),
          entry: 600.5,
          stop: 599.5,
          target: 603,
          invalidation: { level: 'VWAP', side: 'below', label: '2m close below VWAP' },
          regime: 'G1',
        },
      },
    ])
  })

  it('takes none an N blocks', () => {
    expect(woken([signal({ blocked: ['N2: target 1.2R away'] })], { now: at(7) })).toEqual([])
  })

  it('waits for the next candle, so that the last of the confirmation is final', () => {
    expect(woken([signal()], { candles: minutes(6), now: at(6) })).toEqual([])
    expect(woken([signal()], { candles: minutes(7), now: at(6) })).toHaveLength(1)
  })

  it('takes none confirmed before it began to watch', () => {
    expect(woken([signal()], { since: at(6) + 1, now: at(7) })).toEqual([])
    expect(woken([signal()], { since: at(6), now: at(7) })).toHaveLength(1)
  })

  it('takes none that is old news, as after the machine slept', () => {
    expect(woken([signal()], { now: at(11) })).toHaveLength(1)
    expect(woken([signal()], { now: at(11) + 1 })).toEqual([])
  })

  it('takes a setup confirmed again while its trade is open as the same trade', () => {
    const again = signal({ time: at(12), entry: 600.8 })
    expect(woken([signal(), again], { since: at(8), now: at(13) })).toEqual([])
  })

  it('takes one confirmed after the earlier trade ended', () => {
    const again = signal({ time: at(12), entry: 600.8 })
    const stopped = minutes(20, { 8: { low: 599 } })
    expect(woken([signal(), again], { candles: stopped, since: at(8), now: at(13) }).map((one) => one.key)).toEqual([
      `setup:E2:long:VWAP:${at(12)}`,
    ])
  })

  it('wakes with each of two setups of a rule on one candle, by their levels', () => {
    const levels = ['VOL+', 'VOL−'].map((name) => signal({ rule: 'E1', level: { name, price: 600 } }))
    expect(woken(levels, { now: at(7) }).map((one) => one.key)).toEqual([
      `setup:E1:long:VOL+:${at(6)}`,
      `setup:E1:long:VOL−:${at(6)}`,
    ])
  })

  it("reads a 5m chart's trades with its candles' length", () => {
    // Invalidated by the 5m candle closing at 10:10, and stopped only after
    const chart = [5, 10].map((minute) => ({ ...minutes(1)[0], time: at(minute), ...(minute === 10 && { low: 599 }) }))
    const confirmations = [{ ...chart[0], close: 599.8, end: at(10), vwap: 600 }]
    const signals = [signal({ time: at(5) }), signal({ time: at(10) })]
    expect(setupWakes('SPY', { signals, candles: confirmations }, chart, '5m', at(8), at(11)).map((one) => one.key)).toEqual([
      `setup:E2:long:VWAP:${at(10)}`,
    ])
  })

  it("isn't held back by a blocked one", () => {
    const blocked = signal({ blocked: ['N2: no level in the way to aim at'], target: null })
    expect(woken([blocked, signal({ time: at(12) })], { now: at(13) })).toHaveLength(1)
  })
})

describe('unconfirmedEntry', () => {
  const card = (more: Partial<RecommendationCard> = {}) =>
    ({
      kind: 'recommendation',
      symbol: 'SPY',
      action: 'Open Long',
      rule: 'E2',
      entry: 600.7,
      stop: 599,
      time: at(9) * 1000,
      ...more,
    }) as RecommendationCard
  // One quiet confirmation candle: the detectors had something to look at
  const looked = [{ ...minutes(1)[0], end: at(2), vwap: null }]
  const unconfirmed = (one: RecommendationCard, signals = [signal()], candles = minutes(20)) =>
    unconfirmedEntry(one, { signals, candles: looked }, candles, '1m')

  it('says nothing with no result of the detectors, as at 15m or with no ATR', () => {
    expect(unconfirmedEntry(card(), null, minutes(20), '15m')).toBeNull()
    expect(unconfirmedEntry(card(), { signals: [], candles: [] }, minutes(20), '1m')).toBeNull()
  })

  it('marks an entry E1-E4 with no confirmed setup', () => {
    expect(unconfirmed(card(), [])).toBe(true)
    expect(unconfirmed(card({ rule: 'E3' }))).toBe(true)
    expect(unconfirmed(card({ action: 'Open Short' }))).toBe(true)
    expect(unconfirmed(card({ time: at(5) * 1000 }))).toBe(true)
    expect(unconfirmed(card(), [signal({ blocked: ['N1: before 09:35'] })])).toBe(true)
  })

  it('takes the one of a setup still standing', () => {
    expect(unconfirmed(card())).toBe(false)
    expect(unconfirmed(card({ rule: 'E2, G1' }))).toBe(false)
  })

  it('marks one said after the trade of the setup ended, unless it has its prices', () => {
    const stopped = minutes(20, { 7: { low: 599 } })
    expect(unconfirmed(card(), [signal()], stopped)).toBe(true)
    expect(unconfirmed(card({ entry: 600.5, stop: 599.5 }), [signal()], stopped)).toBe(false)
  })

  it('marks nothing else', () => {
    expect(unconfirmed(card({ action: 'Close' }), [])).toBe(false)
    expect(unconfirmed(card({ rule: 'R9' }), [])).toBe(false)
  })
})
