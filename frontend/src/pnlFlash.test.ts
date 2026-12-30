import { describe, expect, test } from 'vitest'
import {
  advance,
  DEFAULT_PNL_FLASH_PREFS as PREFS,
  flashesOn,
  flashLabel,
  NO_FLASH_STATE,
  PACE_STEPS,
  paceOf,
  PACES,
  parseSteps,
  pnlFlashPrefsOf,
  SETTLE_MS,
  STEP_KINDS,
  stepAt,
  stepsReached,
  stepsSample,
  stepsText,
  type PnlFlash,
} from './pnlFlash.ts'
import type { AccountMessage, PositionRow } from './types.ts'

type Available = Extract<AccountMessage, { available: true }>

const share = (percent: number | null, over: Partial<PositionRow> = {}): PositionRow => ({
  id: 1,
  symbol: 'SPY',
  sec_type: 'STK',
  underlying: 'SPY',
  expiry: null,
  strike: null,
  right: null,
  qty: 10,
  avg_price: 600,
  cost: 6000,
  market_value: null,
  unrealized: null,
  unrealized_pct: percent,
  realized: null,
  realized_pct: null,
  ...over,
})
const call = (percent: number | null, over: Partial<PositionRow> = {}) =>
  share(percent, { id: 2, sec_type: 'OPT', expiry: '20261106', strike: 650, right: 'C', ...over })
const future = (percent: number | null, over: Partial<PositionRow> = {}) =>
  share(percent, {
    id: 3,
    symbol: 'ES',
    sec_type: 'FUT',
    underlying: 'ES1',
    contract_month: '202703',
    followed: true,
    ...over,
  })

const account = (positions: PositionRow[], over: Partial<Available> = {}): Available => ({
  type: 'account',
  available: true,
  stale: false,
  account: 'DU1',
  mode: 'paper',
  accounts: 1,
  currency: 'USD',
  net_liquidation: null,
  cash: null,
  buying_power: null,
  daily_pnl: null,
  daily_pnl_pct: null,
  positions,
  orders: [],
  trades: [],
  ...over,
})

// What each message flashes, a second apart
function play(messages: (AccountMessage | null)[], prefs = PREFS): number[][] {
  let state = NO_FLASH_STATE
  return messages.map((message, i) => {
    const next = advance(state, message, prefs, i * 1000)
    state = next.state
    return next.flashes.map(({ tone, step }) => (tone === 'negative' ? -step : step))
  })
}
const calls = (...percents: (number | null)[]) => play(percents.map((percent) => account([call(percent)])))

describe('steps', () => {
  test('go on past the last by the last gap', () => {
    expect(stepAt(PREFS.options, 14)).toBe(250)
    expect(stepAt(PREFS.options, 15)).toBe(300)
    expect(stepsReached(PREFS.options, 299)).toBe(14)
    expect(stepsReached(PREFS.options, 300)).toBe(15)
    expect(stepsReached(PREFS.futures, -4)).toBe(8)
  })

  test('of a single one are its multiples', () => {
    expect(stepsReached([10], 35)).toBe(3)
    expect(stepAt([10], 3)).toBe(30)
  })

  test('are none short of the first', () => {
    expect(stepsReached(PREFS.shares, 0.9)).toBe(0)
    expect(stepsReached(PREFS.shares, 7.5)).toBe(5)
  })
})

describe('advance', () => {
  test('flashes each step as it is reached, not what was there at first', () => {
    expect(calls(15, 19, 20, 25, 31)).toEqual([[], [], [20], [], [30]])
  })

  test('flashes only the furthest of the steps passed at once', () => {
    expect(calls(5, 47)).toEqual([[], [40]])
  })

  test('flashes a loss too', () => {
    expect(calls(-5, -10, -20)).toEqual([[], [-10], [-20]])
  })

  test('flashes nothing on the way back to zero', () => {
    expect(calls(35, 25, 12, 3)).toEqual([[], [], [], []])
  })

  test('flashes a step again only after the one before it', () => {
    expect(calls(15, 20, 19, 20, 11, 20, 10, 20)).toEqual([[], [20], [], [], [], [], [], [20]])
    expect(calls(5, 10, 1, 10, 0, 10)).toEqual([[], [10], [], [], [], [10]])
  })

  test('starts the other side anew across zero', () => {
    expect(calls(12, -10, 10)).toEqual([[], [-10], [10]])
  })

  test('uses the steps of each kind, a short as a long', () => {
    expect(play([account([share(0, { qty: -10 }), future(0)]), account([share(1, { qty: -10 }), future(0.25)])])).toEqual([
      [],
      [1, 0.25],
    ])
  })

  test('takes what it hears after stale data or of another account as the start', () => {
    expect(play([account([call(5)]), account([call(5)], { stale: true }), account([call(25)])])).toEqual([[], [], []])
    expect(play([account([call(5)]), account([call(25)], { mode: 'live' })])).toEqual([[], []])
    expect(play([account([call(5)]), null, account([call(25)])])).toEqual([[], [], []])
  })

  test('waits for a % not known yet', () => {
    expect(calls(null, 25, 30)).toEqual([[], [], [30]])
  })

  test('takes other steps as a new start', () => {
    const first = advance(NO_FLASH_STATE, account([call(12)]), PREFS, 0)
    expect(advance(first.state, account([call(12)]), { ...PREFS, options: [5, 12] }, 1000).flashes).toEqual([])
  })

  test('flashes nothing while a changed holding settles', () => {
    const half = (percent: number) => account([call(percent, { qty: 5 })])
    // Doubled for a moment after a Close Half, then right, then a real step
    expect(play([account([call(12)]), half(24), half(12), half(12), half(12), half(20)])).toEqual([[], [], [], [], [], [20]])
    // The first one past the wait is still only the start
    const before = advance(NO_FLASH_STATE, account([call(12)]), PREFS, 0)
    const changed = advance(before.state, half(6), PREFS, 1000)
    expect(advance(changed.state, half(12), PREFS, 1000 + SETTLE_MS).flashes).toEqual([])
  })

  test('is off with its switch', () => {
    expect(play([account([call(5)]), account([call(15)])], { ...PREFS, on: false })).toEqual([[], []])
  })

  test('numbers the flashes of one holding apart', () => {
    let state = advance(NO_FLASH_STATE, account([call(5)]), PREFS, 0).state
    const one = advance(state, account([call(10)]), PREFS, 1)
    state = one.state
    expect(advance(state, account([call(20)]), PREFS, 2).flashes[0].serial).toBe(one.flashes[0].serial + 1)
  })
})

describe('on a chart', () => {
  const flash = (position: PositionRow, over: Partial<PnlFlash> = {}): PnlFlash => ({
    serial: 1,
    position,
    tone: 'positive',
    step: 20,
    ...over,
  })

  test("a call is on its contract's and its underlying's", () => {
    const flashes = [flash(call(20))]
    expect(flashesOn(flashes, { conId: 2 }, 'SPY')).toHaveLength(1)
    expect(flashesOn(flashes, { conId: 9 }, 'SPY')).toHaveLength(0)
    expect(flashesOn(flashes, null, 'SPY')).toHaveLength(1)
    expect(flashesOn(flashes, null, 'QQQ')).toHaveLength(0)
  })

  test("shares are on their ticker's, not on a contract's", () => {
    expect(flashesOn([flash(share(1))], null, 'SPY')).toHaveLength(1)
    expect(flashesOn([flash(share(1))], { conId: 2 }, 'SPY')).toHaveLength(0)
  })

  test("only the month followed is on a continuous future's", () => {
    const symbol = 'ES1!'
    expect(flashesOn([flash(future(1, { underlying: symbol }))], null, symbol)).toHaveLength(1)
    expect(flashesOn([flash(future(1, { underlying: symbol, followed: false }))], null, symbol)).toHaveLength(0)
  })

  test('names the holding and the step, signed', () => {
    expect(flashLabel(flash(call(20)))).toBe('SPY 06 Nov 26 650 C +20%')
    expect(flashLabel(flash(share(-7.5), { tone: 'negative', step: 7.5 }))).toBe('SPY −7.5%')
  })
})

describe('preferences', () => {
  test('reads what was kept, field by field', () => {
    expect(pnlFlashPrefsOf(undefined)).toEqual(PREFS)
    expect(pnlFlashPrefsOf({ on: false, options: [5, 10], shares: [3, 2], futures: 'x' })).toEqual({
      ...PREFS,
      on: false,
      options: [5, 10],
    })
  })

  test('tells the pace of the steps kept, and the ones of none', () => {
    for (const { id: kind } of STEP_KINDS)
      for (const { id: pace } of PACES) {
        const { steps } = PACE_STEPS[kind][pace]
        expect(paceOf(kind, steps)).toBe(pace)
        // Each is one the field takes and that is read back as it was
        expect(parseSteps(stepsText(steps))).toEqual({ ok: true, value: steps })
      }
    expect(paceOf('options', [5, 12])).toBe('custom')
    expect(paceOf('shares', PACE_STEPS.options.slow.steps)).toBe('custom')
  })

  test('each pace goes on as its description says', () => {
    const at = (steps: readonly number[], from: number) => [0, 1, 2].map((n) => stepAt(steps, steps.length + from + n))
    expect(at(PACE_STEPS.options.slow.steps, 0)).toEqual([150, 200, 250])
    expect(at(PACE_STEPS.options.aggressive.steps, 19)).toEqual([100, 105, 110])
    expect(at(PACE_STEPS.shares.slow.steps, 0)).toEqual([10, 15, 20])
    expect(at(PACE_STEPS.shares.aggressive.steps, 0)).toEqual([6, 7, 8])
    expect(at(PACE_STEPS.futures.slow.steps, 0)).toEqual([2, 3, 4])
    expect(at(PACE_STEPS.futures.aggressive.steps, 0)).toEqual([1.25, 1.5, 1.75])
    expect(stepsSample([0.1])).toBe('±0.1%, ±0.2%, ±0.3%, ±0.4%…')
  })

  test('reads the steps typed', () => {
    expect(parseSteps(' 10,20 , 7e1')).toMatchObject({ ok: false })
    expect(parseSteps('0.25, .5, 1')).toEqual({ ok: true, value: [0.25, 0.5, 1] })
    for (const text of ['', '10,', '0, 1', '10, 10', '20, 10', '-5', Array.from({ length: 31 }, (_, i) => i + 1).join()])
      expect(parseSteps(text).ok).toBe(false)
    expect(parseSteps(stepsText(PREFS.shares))).toEqual({ ok: true, value: PREFS.shares })
  })
})
