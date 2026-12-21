import { describe, expect, it } from 'vitest'
import { runSession, sessionWindows, simulate, summarize, type BenchSetup, type SessionData, type Trade } from './bench.ts'
import fixture from './benchFixture.json'
import type { Candle } from './types.ts'

// Unix seconds of an ET time of a winter day
const at = (time: string) => Date.parse(`2026-12-16T${time}:00-05:00`) / 1000

type Ohlc = [open: number, high: number, low: number, close: number]

/** 1-minute candles one after another from 10:00. */
const minutes = (rows: readonly Ohlc[], from = '10:00'): Candle[] =>
  rows.map(([open, high, low, close], i) => ({ time: at(from) + i * 60, open, high, low, close, volume: 1 }))

// A long at 100 with its stop at 99: R is 1. Its S3 is a close under 99.5
const LONG: Trade = {
  direction: 'long',
  time: at('10:00'),
  entry: 100,
  stop: 99,
  target: 102,
  invalidation: { level: 99.5, side: 'below', label: '' },
}

const run = (rows: readonly Ohlc[], trade: Partial<Trade> = {}, confirmations: { end: number; close: number; vwap: number | null }[] = []) =>
  simulate({ ...LONG, ...trade }, { minutes: minutes(rows), confirmations, exitMinute: 15 * 60 + 30 })!

describe('a setup managed by S1 to S4', () => {
  it('stops out before anything else', () => {
    expect(run([[100, 100.4, 99.8, 99.9], [99.9, 99.9, 98.8, 99]])).toEqual({
      r: -1,
      mfe: 0.4,
      mae: 1,
      first: 'stop',
      ended: 'stop',
      exitTime: at('10:02'),
    })
  })

  it('takes half at 1R and the rest at the target', () => {
    expect(run([[100, 101.1, 99.9, 101], [101, 102.5, 100.5, 102]])).toEqual({
      r: 1.5,
      mfe: 2,
      mae: 0.1,
      first: 'target',
      ended: 'target',
      exitTime: at('10:02'),
    })
  })

  it('moves the stop to break-even after the half', () => {
    expect(run([[100, 101.1, 99.9, 101], [101, 101.1, 99.9, 100], [100, 100, 98, 98]])).toMatchObject({
      r: 0.5,
      first: 'stop',
      ended: 'break-even',
      exitTime: at('10:02'),
    })
  })

  it('takes everything at a target closer than 1R, as an N2 one is', () => {
    expect(run([[100, 100.9, 99.9, 100.8]], { target: 100.8 })).toMatchObject({ r: 0.8, ended: 'target' })
  })

  it('reads a candle that reaches both as stopped', () => {
    expect(run([[100, 103, 98, 102]])).toMatchObject({ r: -1, mfe: 0, first: 'stop', ended: 'stop' })
  })

  it('fills a stop the candle opened past at its open', () => {
    expect(run([[100, 100.1, 99.8, 100], [98.5, 98.6, 98.4, 98.5]])).toMatchObject({ r: -1.5, ended: 'stop' })
  })

  it('closes on the confirmation candle that invalidates it (S3)', () => {
    const rows: Ohlc[] = [[100, 100.2, 99.3, 99.4], [99.4, 99.6, 99.2, 99.4], [99.4, 103, 99.4, 103]]
    expect(run(rows, {}, [{ end: at('10:02'), close: 99.4, vwap: null }])).toMatchObject({
      r: -0.6,
      ended: 'S3',
      exitTime: at('10:02'),
    })
  })

  it('reads the VWAP of each candle for a VWAP invalidation', () => {
    const rows: Ohlc[] = [[100, 100.2, 99.8, 99.9], [99.9, 100, 99.6, 99.8]]
    const trade: Partial<Trade> = { invalidation: { level: 'VWAP', side: 'below', label: '' } }
    expect(run(rows, trade, [{ end: at('10:01'), close: 99.9, vwap: 99.8 }, { end: at('10:02'), close: 99.8, vwap: 99.85 }])).toMatchObject({
      r: -0.2,
      ended: 'S3',
      exitTime: at('10:02'),
    })
  })

  it('closes what is left at the S4 hour', () => {
    const found = simulate(
      { ...LONG, time: at('15:28') },
      { minutes: minutes([[100, 100.3, 99.9, 100.1], [100.1, 100.3, 100, 100.2], [100.2, 105, 90, 90]], '15:28'), confirmations: [], exitMinute: 15 * 60 + 30 },
    )
    expect(found).toMatchObject({ r: 0.2, first: null, ended: 'S4', exitTime: at('15:30') })
  })

  it('gives nothing with no candle left before the S4 hour', () => {
    expect(simulate({ ...LONG, time: at('15:30') }, { minutes: minutes([[100, 101, 99, 100]], '15:30'), confirmations: [], exitMinute: 15 * 60 + 30 })).toBeNull()
  })

  it('manages a short the same way, the other way up', () => {
    const short: Partial<Trade> = { direction: 'short', stop: 101, target: 98, invalidation: { level: 100.5, side: 'above', label: '' } }
    expect(run([[100, 100.1, 98.9, 99], [99, 99.5, 97.5, 98]], short)).toMatchObject({ r: 1.5, mfe: 2, mae: 0.1, ended: 'target' })
  })

  it('with no target takes half at 1R and runs', () => {
    expect(run([[100, 101.5, 99.9, 101], [101, 103, 100.5, 102.6]], { target: null })).toMatchObject({ r: 1.8, ended: 'S4' })
  })
})

// SPY's recorded Dec 16, 9:30 to 11:00, the day before in half hours, and its
// GEX each time the zero gamma or a major changed
const recorded = (): SessionData => {
  // With bars of a constant range of 10 the ATR is 10: M is 0.3
  const daily = Array.from({ length: 20 }, (_, i): Candle => {
    const time = at('09:30') - (25 - i) * 86_400
    return { time, open: 690, high: 695, low: 685, close: 690, volume: 1 }
  })
  const snapshots = fixture.snapshots.map(([time], id) => ({ id, time: time! }))
  return {
    symbol: 'SPY',
    session: '2026-12-16',
    candles: fixture.candles.map(([time, open, high, low, close, volume]) => ({ time, open, high, low, close, volume })),
    daily,
    snapshots,
    profileOf: (id) => {
      const [, zero_gamma, positive, negative] = fixture.snapshots[id]
      const metric = { zero_gamma, majors: [{ dte: 0, positive, negative }] }
      return { metrics: { VOL: metric, OI: metric } }
    },
    samples: [],
  }
}

describe('a run over a recorded session', () => {
  it('trades each setup the detectors confirm with what was known then', () => {
    const { setups, missing } = runSession(recorded(), { interval: '5m' })
    // The reclaim short of the 9:45 candle: stopped over its high by M, the VWAP in the way of 1.5R
    expect(setups[0]).toMatchObject({
      symbol: 'SPY',
      session_date: '2026-12-16',
      rule: 'E3',
      direction: 'short',
      time: at('09:50'),
      entry: 689.4,
      stop: 692.17,
      blocked: [expect.stringMatching(/^N2/)],
      repeated: false,
      ended: 'target',
    })
    expect(missing).toEqual(['E4: no RVOL', 'no book: no walls', 'no pre-market candles: no PMH nor PML', 'candles end at 11:00'])
  })

  it('reads the walls, the GEX and the previous day as missing where there are none', () => {
    const data = recorded()
    const { setups, missing } = runSession({ ...data, snapshots: [], candles: data.candles.filter((one) => one.time >= at('09:30')) }, { interval: '5m' })
    expect(setups.filter((setup) => setup.rule === 'E1')).toEqual([])
    expect(missing).toEqual(expect.arrayContaining(['E1: no GEX', 'no GEX: no zero gamma nor regime', 'no earlier session: no PDH nor PDL']))
  })

  it('gives each session the sessions a chart would have before it', () => {
    const windows = sessionWindows(recorded().candles, 1)
    expect(windows.map((one) => one.session)).toEqual(['2026-12-15', '2026-12-16'])
    expect(windows[1].candles).toHaveLength(90)
    expect(sessionWindows(recorded().candles, 20)[1].candles).toHaveLength(103)
  })

  it('counts a setup confirmed again while its trade is open once', () => {
    const found = [setup({ result_r: 1.5, ended: 'target' }), setup({ repeated: true, result_r: 1.5, ended: 'target' }), setup({ blocked: ['N2: target 0.2R away'], result_r: 0.2, ended: 'target' }), setup({ rule: 'E3', result_r: -1, ended: 'stop' })]
    const [e1, e3, all] = summarize(found)
    expect(e1).toMatchObject({ rule: 'E1', repeated: 1, n2: 1, n1: 0 })
    expect(e1.confirmed).toMatchObject({ count: 1, meanR: 1.5, totalR: 1.5 })
    expect(e1.blocked).toMatchObject({ count: 1, totalR: 0.2 })
    expect(e3.confirmed.ended.stop).toBe(1)
    expect(all.confirmed).toMatchObject({ count: 2, meanR: 0.25, totalR: 0.5 })
  })
})

const setup = (with_: Partial<BenchSetup>): BenchSetup => ({
  symbol: 'SPY',
  session_date: '2026-12-16',
  rule: 'E1',
  direction: 'long',
  time: at('10:00'),
  level_name: 'VOL−',
  level_price: 688,
  entry: 689,
  stop: 688,
  target: 691,
  regime: null,
  blocked: [],
  repeated: false,
  result_r: null,
  mfe_r: null,
  mae_r: null,
  first_touch: null,
  ended: null,
  exit_time: null,
  ...with_,
})
