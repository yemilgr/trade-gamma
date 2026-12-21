import { describe, expect, it } from 'vitest'
import { runSession, type BenchSetup } from './bench.ts'
import { benchQuestion, sampleSetups, type BriefedData } from './benchSample.ts'
import fixture from './benchFixture.json'

const setup = (session: string, time: number, over: Partial<BenchSetup> = {}) =>
  ({ symbol: 'QQQ', session_date: session, time, blocked: [], repeated: false, ended: 'S4', ...over }) as unknown as BenchSetup

// A generator that gives the same numbers every time
const seeded = (seed = 7) => () => (seed = (seed * 48271) % 2147483647) / 2147483647

const itself = (one: BenchSetup) => one

describe('the sample the model is asked about', () => {
  const found = [
    ...[1, 2, 3, 4, 5, 6].map((time) => setup('2026-12-14', time)),
    setup('2026-12-15', 7),
    setup('2026-12-16', 8),
    setup('2026-12-16', 9),
  ]

  it('is spread over the sessions before any gives a second one', () => {
    const picked = sampleSetups(found, itself, 3, seeded())
    expect(picked.map((one) => one.session_date).sort()).toEqual(['2026-12-14', '2026-12-15', '2026-12-16'])
  })

  it('goes round the sessions that have more, up to the cap', () => {
    const picked = sampleSetups(found, itself, 6, seeded())
    const per = (session: string) => picked.filter((one) => one.session_date === session).length
    expect([per('2026-12-14'), per('2026-12-15'), per('2026-12-16')]).toEqual([3, 1, 2])
  })

  it('is all there is under the cap, in time order', () => {
    expect(sampleSetups(found, itself, 100, seeded()).map((one) => one.time)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9])
  })

  it('is random', () => {
    const picks = (seed: number) => sampleSetups(found, itself, 2, seeded(seed)).map((one) => one.time)
    expect(new Set(Array.from({ length: 20 }, (_, i) => picks(i + 1).join())).size).toBeGreaterThan(1)
  })

  it('takes only confirmed ones with a result: not blocked, repeated nor with no time left', () => {
    const others = [
      setup('2026-12-14', 1, { blocked: ['N1: before 09:35'] }),
      setup('2026-12-14', 2, { repeated: true }),
      setup('2026-12-14', 3, { ended: null }),
      setup('2026-12-14', 4),
    ]
    expect(sampleSetups(others, itself, 100).map((one) => one.time)).toEqual([4])
  })
})

describe("what a sampled setup asks", () => {
  const at = (time: string) => Date.parse(`2026-12-16T${time}:00-05:00`) / 1000
  const data: BriefedData = {
    symbol: 'SPY',
    session: '2026-12-16',
    candles: fixture.candles.map(([time, open, high, low, close, volume]) => ({ time, open, high, low, close, volume })),
    // Dailies of a 10-point range, for an ATR of 10
    daily: Array.from({ length: 20 }, (_, i) => {
      const time = at('09:30') - (25 - i) * 86_400
      return { time, open: 690, high: 695, low: 685, close: 690, volume: 1 }
    }),
    snapshots: fixture.snapshots.map(([time], id) => ({ id, time: time! })),
    profileOf: (id) => {
      const [time, zero_gamma, positive, negative] = fixture.snapshots[id]
      const metric = { zero_gamma, majors: [{ dte: 0, positive: positive!, negative: negative! }], net_gex: { total: 5 } }
      return {
        ts: new Date(time! * 1000).toISOString(),
        session_date: '2026-12-16',
        expirations: [{ expected_move: 4 }],
        metrics: { VOL: metric, OI: metric },
      }
    },
    samples: [],
  }
  const { setups, signals } = runSession(data, { interval: '5m', params: { minR: 0 } })
  const signal = signals[setups.findIndex((one) => !one.blocked.length)]
  const asked = benchQuestion(data, signal, '5m')

  it('carries the signal as the page wakes with it', () => {
    const { blocked, ...detected } = signal
    expect(blocked).toEqual([])
    expect(asked.setup).toEqual(detected)
    expect(asked.text).toMatch(/^E[1-4] (long|short) confirmed at \d\d:\d\d ET$/)
    expect(asked.briefing.woken_by).toBe(asked.text)
  })

  it('knows nothing after the close of its confirmation candle', () => {
    const later = {
      ...data,
      candles: data.candles.map((one) => (one.time >= signal.time ? { ...one, high: 999, close: 999 } : one)),
      samples: [{ time: signal.time + 1, bids: [[1, 1] as [number, number]], asks: [] }],
    }
    expect(benchQuestion(later, signal, '5m')).toEqual(asked)
    const last = data.candles.filter((one) => one.time < signal.time).at(-1)!
    expect(asked.briefing.price).toBe(last.close)
    expect(asked.briefing.candles.at(-1)).not.toContain('forming')
  })

  it('has the GEX recorded by then and says what it lacks', () => {
    expect(asked.briefing.gex).toMatchObject({ metric: 'VOL', net_gex: 5 })
    expect(asked.briefing.missing).toContain('Liquidity walls: not loaded')
    expect(asked.briefing.missing).toContain('Drawings: not loaded')
  })
})
