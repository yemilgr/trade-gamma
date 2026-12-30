import { describe, expect, it } from 'vitest'
import { appliesTomorrow, brakeTexts, brakeToast, pauseEnd, tightens } from './brake.ts'
import type { BrakeMessage, BrakeRules } from './types.ts'

const rules = (streak: number | null, pause = 30, most: number | null = null): BrakeRules => ({
  brake_losing_streak: streak,
  brake_pause_minutes: pause,
  brake_max_opens: most,
})

const brake = (given: Partial<BrakeMessage> = {}): BrakeMessage => ({
  type: 'brake',
  mode: 'live',
  rules: rules(3, 30, 6),
  losses: 2,
  opens: 4,
  waiting: 0,
  paused_until: null,
  ...given,
})

// 2026-12-30 11:42:00 ET
const AT = Date.UTC(2026, 11, 30, 16, 42) / 1000

describe('the account header', () => {
  it('says how the day goes against each rule', () => {
    expect(brakeTexts(brake())).toEqual({ losses: '2/3', opens: '4/6', paused: null })
    expect(brakeTexts(brake({ waiting: 1 })).opens).toBe('4/6 (1 waiting)')
    expect(brakeTexts(brake({ paused_until: AT })).paused).toBe('11:42 ET')
  })

  it('says off for a rule that is, and nothing before the backend has said', () => {
    expect(brakeTexts(brake({ rules: rules(null) }))).toEqual({ losses: 'off', opens: 'off', paused: null })
    expect(brakeTexts(null)).toEqual({ losses: '--', opens: '--', paused: null })
  })

  it('ends a pause at the first minute it is over, midnight as 00:00', () => {
    expect(pauseEnd(AT - 59)).toBe('11:42 ET')
    expect(pauseEnd(AT + 1)).toBe('11:43 ET')
    expect(pauseEnd(Date.UTC(2026, 11, 31, 5) / 1000)).toBe('00:00 ET')
  })
})

describe('tightening', () => {
  it.each([
    ['a shorter streak', rules(2, 30, 6), true],
    ['a longer pause', rules(3, 60, 6), true],
    ['fewer Opens', rules(3, 30, 5), true],
    ['the same', rules(3, 30, 6), false],
    ['all looser', rules(4, 10, 9), false],
    ['all off, with a longer pause', rules(null, 90), false],
  ])('%s', (_, chosen, asks) => {
    expect(tightens({ ...chosen }, brake(), {})).toBe(asks)
  })

  it('is asked about when a rule is switched on', () => {
    expect(tightens({ ...rules(5) }, brake({ rules: rules(null) }), {})).toBe(true)
  })

  it('is not in PAPER, and is with no account', () => {
    expect(tightens({ ...rules(1) }, brake({ mode: 'paper' }), {})).toBe(false)
    expect(tightens({ ...rules(1) }, brake({ mode: null }), {})).toBe(true)
    expect(tightens({ ...rules(1) }, null, { ...rules(3) })).toBe(true)
    expect(tightens({ ...rules(3) }, null, { ...rules(3) })).toBe(false)
  })
})

describe('a looser value', () => {
  it('is shown as waiting for tomorrow, beside the one in force', () => {
    const saved = { ...rules(5, 30, null) }
    expect(appliesTomorrow({ key: 'brake_losing_streak' }, saved, brake())).toBe('Applies tomorrow: 5 · Today: 3')
    expect(appliesTomorrow({ key: 'brake_max_opens' }, saved, brake())).toBe('Applies tomorrow: off · Today: 6')
    expect(appliesTomorrow({ key: 'brake_pause_minutes' }, saved, brake())).toBeNull()
  })

  it('is only of the brake', () => {
    expect(appliesTomorrow({ key: 'daily_loss_percent' }, { daily_loss_percent: 5 }, brake())).toBeNull()
  })
})

it('each notice is a popup of its own', () => {
  const notice = { type: 'brake_notice', event: 'paused', text: 'Trading paused until 11:42 ET: 3 losses in a row' } as const
  expect(brakeToast(notice, 4)).toEqual({ key: 'brake:4', kind: 'error', text: notice.text })
})
