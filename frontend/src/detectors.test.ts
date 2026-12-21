import { describe, expect, it } from 'vitest'
import { confirmationCandles, detect, invalidatedAt, liveWalls, type DetectorContext, type DetectorInput } from './detectors.ts'
import type { Candle } from './types.ts'

// Unix seconds of an ET time of a winter day
const at = (date: string, time: string) => Date.parse(`${date}T${time}:00-05:00`) / 1000
const DAY = '2026-12-16'

type Ohlc = [open: number, high: number, low: number, close: number, volume?: number]

/** Candles one after another from a time of DAY. */
function from(time: string, rows: readonly Ohlc[], minutes = 5): Candle[] {
  return rows.map(([open, high, low, close, volume = 1], i) => ({
    time: at(DAY, time) + i * minutes * 60,
    open,
    high,
    low,
    close,
    volume,
  }))
}

// A first candle heavy enough to hold the VWAP at 100 whatever follows
const PIN: Ohlc = [100, 100, 100, 100, 1e12]

// With an ATR of 10: M is 0.3 and the rearm 1.0
const run = (candles: Candle[], context: DetectorContext = {}, extra: Partial<DetectorInput> = {}) =>
  detect({
    candles,
    interval: '5m',
    now: at(DAY, '16:00'),
    atr: 10,
    // Over after the candles of most cases, so that its levels are out of their way
    orMinutes: 30,
    contextAt: () => context,
    ...extra,
  })!

const flat = (price: number, count: number): Ohlc[] => Array<Ohlc>(count).fill([price, price + 0.1, price - 0.1, price])

const stateOf = (found: ReturnType<typeof run>, rule: string) => found.setups.find((setup) => setup.rule === rule)

describe('confirmation candles', () => {
  const minutes = from('09:30', [[1, 2, 0.5, 1.5, 10], [1.5, 3, 1, 2, 20], [2, 2, 2, 2, 5]], 1)

  it('groups a 1m chart in twos, only those closed', () => {
    expect(confirmationCandles(minutes, '1m', at(DAY, '09:33'))).toEqual([
      { time: at(DAY, '09:30'), end: at(DAY, '09:32'), open: 1, high: 3, low: 0.5, close: 2, volume: 30 },
    ])
    expect(confirmationCandles(minutes, '1m', at(DAY, '09:34'))).toHaveLength(2)
  })

  it('takes 2m and 5m candles as they are and has none at another interval', () => {
    expect(confirmationCandles(from('09:30', [PIN]), '5m', at(DAY, '09:35'))).toHaveLength(1)
    expect(confirmationCandles(from('09:30', [PIN], 2), '2m', at(DAY, '09:32'))).toHaveLength(1)
    expect(confirmationCandles(minutes, '3m', at(DAY, '12:00'))).toBeNull()
    expect(confirmationCandles(minutes, '15m', at(DAY, '12:00'))).toBeNull()
  })
})

describe('E1: a rejection of a major level', () => {
  // VOL+ at 110, approached from below: the touch and then a close away
  const before = [PIN, ...flat(108, 3)]
  const context = { majorPositive: 110 }

  it('is armed by a touch from outside and confirmed by a close away', () => {
    const armed = run(from('09:30', [...before, [108, 109.8, 108, 109.9]]), context)
    expect(stateOf(armed, 'E1')).toMatchObject({ state: 'armed', direction: 'short', time: at(DAY, '09:55') })
    expect(armed.signals).toEqual([])

    const found = run(from('09:30', [...before, [108, 109.8, 108, 109.9], [109.9, 110.2, 108.5, 109]]), context)
    expect(stateOf(found, 'E1')).toMatchObject({ state: 'confirmed', direction: 'short', time: at(DAY, '10:00') })
    const [signal] = found.signals
    expect(signal).toMatchObject({
      rule: 'E1',
      direction: 'short',
      time: at(DAY, '10:00'),
      entry: 109,
      blocked: [],
      invalidation: { level: 110, side: 'above', label: '5m close above VOL+ 110.00' },
    })
    expect(signal.stop).toBeCloseTo(110.5) // the candle's high 110.2 plus M
    expect(signal.target).toBe(100) // the first level below the entry, the VWAP
  })

  it('has no touch when the price was already at the level', () => {
    const found = run(from('09:30', [[109.9, 109.9, 109.9, 109.9, 1e12], ...flat(109.9, 3), [109.9, 110, 109, 109]]), context)
    expect(stateOf(found, 'E1')).toBeUndefined()
  })

  it('is invalidated by a close through the level and counts again after moving 0.1 ATR away', () => {
    const touch: Ohlc = [108, 109.8, 108, 109.9]
    const through: Ohlc = [109.9, 110.6, 109.9, 110.5]
    const crossed = run(from('09:30', [...before, touch, through]), context)
    expect(stateOf(crossed, 'E1')).toMatchObject({ state: 'invalidated' })
    // Back below, but never 1.0 away: the touch from below doesn't count
    const near: Ohlc[] = [[110.5, 110.5, 109.2, 109.5], [109.5, 109.8, 109.3, 109.5]]
    expect(stateOf(run(from('09:30', [...before, touch, through, ...near]), context), 'E1')).toMatchObject({
      state: 'invalidated',
    })
    const rearmed = run(from('09:30', [...before, touch, through, ...flat(108, 1), [108, 109.8, 108, 109]]), context)
    expect(stateOf(rearmed, 'E1')).toMatchObject({ state: 'confirmed' })
  })

  it('is invalidated once confirmed, by a close on the other side', () => {
    const found = run(
      from('09:30', [...before, [108, 109.8, 108, 109], [109, 110.6, 109, 110.5]]),
      context,
    )
    expect(stateOf(found, 'E1')).toMatchObject({ state: 'invalidated' })
    expect(found.signals).toHaveLength(1)
  })

  // QQQ and SPY's case of 2026-12-20: VOL− 688, ATR 11.8314
  const spy: Ohlc[] = [
    [691.89, 692.28, 690.81, 691.85, 1464292],
    [691.85, 692.24, 690.86, 692.21, 752063],
    [692.22, 692.39, 691, 691.1, 669160],
    [691.11, 691.87, 689.39, 689.4, 982259],
    [689.38, 689.88, 688.49, 688.72, 735746],
    [688.7, 689.57, 688.33, 689.21, 701746],
  ]

  it('prices the SPY case of Dec 16, 10:00, and N2 blocks it with the VWAP in the way', () => {
    const found = run(from('09:30', spy), { majorPositive: 693, majorNegative: 688, zeroGamma: 691.6687 }, { atr: 11.8314 })
    const signal = found.signals.find(({ rule }) => rule === 'E1')!
    expect(signal).toMatchObject({ rule: 'E1', direction: 'long', entry: 689.21, time: at(DAY, '10:00'), regime: 'G2' })
    expect(signal.stop).toBeCloseTo(687.65, 2)
    expect(signal.target).toBeCloseTo(690.5, 0) // the VWAP, not the zero gamma behind it
    expect(signal.blocked).toEqual([expect.stringMatching(/^N2: target 0\.\dR away$/)])
    expect(stateOf(found, 'E1')).toMatchObject({ state: 'blocked' })
  })

  it('confirms the SPY case with a smaller R to ask for, a variant', () => {
    const found = run(from('09:30', spy), { majorNegative: 688 }, { atr: 11.8314, params: { minR: 0.4 } })
    expect(found.signals.find(({ rule }) => rule === 'E1')!.blocked).toEqual([])
    expect(stateOf(found, 'E1')).toMatchObject({ state: 'confirmed' })
  })
})

describe('N1', () => {
  it('blocks a setup confirmed before 9:35 or from 15:30', () => {
    const rows: Ohlc[] = [...flat(108, 1), [108, 109.8, 108, 109]]
    const late = run(from('15:20', [PIN, ...rows]), { majorPositive: 110 })
    expect(late.signals[0].blocked).toEqual(['N1: after 15:30'])
    const early = run(from('09:30', [PIN, [108, 109.8, 108, 109]], 2), { majorPositive: 110 }, { interval: '2m' })
    expect(early.signals[0].blocked).toEqual(['N1: before 9:35'])
  })
})

describe('E2: a VWAP bounce', () => {
  const coming = [PIN, ...flat(102, 3)]
  const context = { lines: [106] }

  it('takes 3 candles on a side, a touch and a close away, and counts the move’s high', () => {
    const found = run(from('09:30', [...coming, [102, 104, 102, 102], [102, 102, 100.2, 101]]), context)
    expect(stateOf(found, 'E2')).toMatchObject({ state: 'confirmed', direction: 'long' })
    expect(found.signals[0]).toMatchObject({
      rule: 'E2',
      direction: 'long',
      entry: 101,
      target: 104, // the move's high, nearer than the line
      invalidation: { level: 'VWAP', side: 'below', label: '5m close below VWAP' },
    })
    expect(found.signals[0].stop).toBeCloseTo(99.7)
  })

  it('needs those 3 candles', () => {
    const found = run(from('09:30', [PIN, ...flat(102, 2), [102, 102, 100.2, 101]]), context)
    expect(stateOf(found, 'E2')).toBeUndefined()
  })

  it('is invalidated by a close across', () => {
    const found = run(from('09:30', [...coming, [102, 102, 99, 99.5]]), context)
    expect(stateOf(found, 'E2')).toMatchObject({ state: 'invalidated' })
  })
})

describe('E3: a VWAP reclaim', () => {
  // The first candle's high is the opening range's, far enough to aim at
  const cross: Ohlc[] = [[100, 110, 90, 100, 1e12], ...flat(99, 3), [99, 101.2, 99, 101]]
  const context = {}

  it('is armed by the cross and confirmed by the first retest that holds', () => {
    expect(stateOf(run(from('09:30', cross), context), 'E3')).toMatchObject({
      state: 'armed',
      direction: 'long',
      since: at(DAY, '09:55'),
    })
    const found = run(from('09:30', [...cross, ...flat(101, 1), [101, 101, 100.1, 100.6]]), context)
    expect(stateOf(found, 'E3')).toMatchObject({ state: 'confirmed', time: at(DAY, '10:05') })
    expect(found.signals[0]).toMatchObject({ rule: 'E3', entry: 100.6, invalidation: { level: 'VWAP', side: 'below' } })
  })

  it('is invalidated by a close back across', () => {
    const found = run(from('09:30', [...cross, [101, 101, 99.4, 99.5]]), context)
    expect(stateOf(found, 'E3')).toMatchObject({ state: 'invalidated' })
    expect(found.signals).toEqual([])
  })

  it('expires with no retest in 6 confirmation candles', () => {
    expect(stateOf(run(from('09:30', [...cross, ...flat(101, 5)]), context), 'E3')).toMatchObject({ state: 'armed' })
    expect(stateOf(run(from('09:30', [...cross, ...flat(101, 6)]), context), 'E3')).toMatchObject({ state: 'expired' })
    // A variant waits longer
    const longer = run(from('09:30', [...cross, ...flat(101, 6)]), context, { params: { retestCandles: 8 } })
    expect(stateOf(longer, 'E3')).toMatchObject({ state: 'armed' })
  })
})

describe('E4: an opening range breakout', () => {
  // Five earlier sessions for the RVOL, far below so that their levels are out of the way
  const history: Candle[] = ['09', '10', '11', '14', '15'].flatMap((day) =>
    from('09:30', flat(50, 8)).map((candle) => ({
      ...candle,
      time: at(`2026-12-${day}`, '09:30') + (candle.time - at(DAY, '09:30')),
      volume: 100,
    })),
  )
  const range: Ohlc[] = [
    [100, 101, 99, 100, 100],
    [100, 101, 99, 100, 100],
    [100, 101, 99, 100, 100],
  ]
  const day = (rows: Ohlc[]) => [...history, ...from('09:30', [...range, ...rows])]
  const context = { lines: [110] }
  const e4 = (candles: Candle[]) => run(candles, context, { orMinutes: 15 })

  it('confirms a close outside with volume', () => {
    const found = e4(day([[100, 101.6, 100, 101.5, 200]]))
    expect(found.signals[0]).toMatchObject({
      rule: 'E4',
      direction: 'long',
      entry: 101.5,
      target: 110,
      invalidation: { level: 101, side: 'below', label: '5m close below ORH 101.00' },
    })
    expect(found.signals[0].stop).toBeCloseTo(99.7)
    expect(stateOf(found, 'E4')).toMatchObject({ state: 'confirmed' })
  })

  it('has none without volume', () => {
    const found = e4(day([[100, 101.6, 100, 101.5, 140]]))
    expect(found.signals).toEqual([])
    expect(stateOf(found, 'E4')).toBeUndefined()
  })

  it('says it lacks the RVOL with no earlier sessions', () => {
    const found = e4(from('09:30', [...range, [100, 101.6, 100, 101.5, 200]]))
    expect(found.missing).toContain('E4: no RVOL')
  })

  it('is invalidated back inside the range', () => {
    const found = e4(day([[100, 101.6, 100, 101.5, 200], [101.5, 101.5, 100, 100.5, 100]]))
    expect(stateOf(found, 'E4')).toMatchObject({ state: 'invalidated' })
  })
})

describe('the regime', () => {
  const candles = from('09:30', flat(102, 2))

  it('is G1 above the zero gamma, G2 below and N3 within M of it', () => {
    expect(run(candles, { zeroGamma: 101 }).regime).toBe('G1')
    expect(run(candles, { zeroGamma: 103 }).regime).toBe('G2')
    expect(run(candles, { zeroGamma: 102.2 }).regime).toBe('N3')
    expect(run(candles).regime).toBeNull()
  })
})

describe('before the open', () => {
  it('has nothing of the day yet, and not the day before’s setups', () => {
    const yesterday = from('09:30', [PIN, [108, 109.8, 108, 109]]).map((one) => ({ ...one, time: one.time - 86_400 }))
    const premarket = from('08:00', flat(108, 1)).map((one) => ({ ...one, premarket: true }))
    const found = run([...yesterday, ...premarket], { majorPositive: 110 })
    expect(found).toMatchObject({ candles: [], setups: [], signals: [] })
  })
})

describe('what is missing', () => {
  it('says there is no GEX for E1 and finds nothing with no ATR', () => {
    expect(run(from('09:30', flat(102, 2))).missing).toContain('E1: no GEX')
    const found = run(from('09:30', flat(102, 2)), {}, { atr: null })
    expect(found).toMatchObject({ setups: [], signals: [], regime: null, missing: ['No ATR: no setup can be measured'] })
  })
})

describe('the live walls of an instant', () => {
  const samples = [0, 10, 20, 30, 40, 50, 60, 70, 80].map((time) => ({
    time,
    bids: [[99, 1000] as [number, number], [98, 1] as [number, number]],
    asks: [[101, 1] as [number, number]],
  }))

  it('are those held by then, from what was sampled by then', () => {
    const wallsAt = liveWalls(samples, { floor: 0.6, minSeconds: 60 })
    expect(wallsAt(50)).toEqual([])
    expect(wallsAt(80)).toEqual([99])
  })
})

describe('when an invalidation holds', () => {
  const candles = from('10:00', [[100, 100.5, 99.5, 100], [100, 101.5, 100, 101], [101, 101, 98.5, 99]])
  const now = at(DAY, '12:00')
  const below = { level: 100, side: 'below', label: '5m close below 100' } as const
  const above = { level: 100.5, side: 'above', label: '5m close above 100.50' } as const

  it('is at the first candle that closes on that side of the level', () => {
    expect(invalidatedAt(below, candles, '5m', now, at(DAY, '10:00'))).toBe(at(DAY, '10:15'))
    expect(invalidatedAt(above, candles, '5m', now, at(DAY, '10:00'))).toBe(at(DAY, '10:10'))
  })

  it('takes only candles that closed, and after the instant it was said', () => {
    expect(invalidatedAt(below, candles, '5m', at(DAY, '10:14'), at(DAY, '10:00'))).toBeNull()
    expect(invalidatedAt(above, candles, '5m', now, at(DAY, '10:10'))).toBeNull()
  })

  it('takes the VWAP at its value at each candle', () => {
    // It closes under the first VWAP (100) only after the VWAP has risen to about 103
    const rising = from('09:30', [
      [100, 100, 100, 100, 1],
      [106, 106.5, 105.5, 106, 1],
      [106, 106.2, 101.8, 102, 0.001],
    ])
    const vwapBelow = { level: 'VWAP', side: 'below', label: '5m close below VWAP' } as const
    expect(invalidatedAt(vwapBelow, rising, '5m', now, at(DAY, '09:30'))).toBe(at(DAY, '09:45'))
    expect(invalidatedAt({ ...vwapBelow, level: 100 }, rising, '5m', now, at(DAY, '09:30'))).toBeNull()
  })

  it('groups a 1m chart in twos', () => {
    // 09:30 closes under 100 but its pair closes over it
    const minutes = from('09:30', [[100, 101, 99, 99], [99, 101, 99, 101], [101, 101, 99, 100.5], [100.5, 101, 99, 99.5]], 1)
    expect(invalidatedAt(below, minutes, '1m', now, at(DAY, '09:30'))).toBe(at(DAY, '09:34'))
  })

  it('is not looked at on a chart with no confirmation candle', () => {
    expect(invalidatedAt(below, candles, '15m', now, at(DAY, '10:00'))).toBeNull()
  })
})
