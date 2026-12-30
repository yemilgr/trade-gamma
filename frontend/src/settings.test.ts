import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  unusedReason,
  draftsOf,
  effectiveOf,
  envPlaceholder,
  formatSetting,
  loadSettings,
  normalizeWatchlist,
  parseSetting,
  premarketOn,
  toggledPremarket,
  reloadsCharts,
  resolveDrafts,
  sectionOf,
  sectionsWithErrors,
  tabOf,
  tabsOf,
  tabsWithErrors,
  sections,
  adoptSettings,
  saveSettings,
  SETTINGS,
  optionLabel,
  type SettingKey,
} from './settings.ts'
import { prefs } from './prefs.ts'
import { stubStorage } from './prefsTestStorage.ts'

afterEach(() => vi.unstubAllGlobals())

const KEY = 'trade-gamma.settings'

describe('the table', () => {
  it("has the spec's fields in order, never api_port nor db_path", () => {
    expect(SETTINGS.map((s) => s.key)).toEqual([
      'ib_host',
      'ib_client_id',
      'gex_watchlist',
      'gex_cycle_seconds',
      'gex_batch_size',
      'gex_batch_timeout',
      'gex_em_multiple',
      'gex_strike_window_pct',
      'liq_watchlist',
      'liq_depth_rows',
      'liq_sample_seconds',
      'candle_history_sessions',
      'premarket_candles',
      'log_level',
      'daily_loss_percent',
      'brake_losing_streak',
      'brake_pause_minutes',
      'brake_max_opens',
      'order_budget_percent',
      'order_risk_percent',
      'order_ticket',
      'order_type',
      'order_sl_percent',
      'order_tp_percent',
      'order_tp_r',
      'order_outside_rth_offset_percent',
      'fut_budget_percent',
      'fut_risk_percent',
      'fut_order_ticket',
      'fut_order_type',
      'fut_sl_percent',
      'fut_tp_percent',
      'fut_tp_r',
      'opt_budget_percent',
      'opt_risk_percent',
      'opt_order_type',
      'opt_sl_percent',
      'opt_tp_percent',
      'opt_selection',
      'opt_order_ticket',
      'opt_min_volume',
      'opt_min_delta',
      'opt_target_delta',
      'opt_num_strikes',
      'opt_allow_0dte',
      'opt_max_iv_rank',
      'opt_max_iv_hv_ratio',
      'companion_min_interval_minutes',
      'companion_review_minutes',
      'companion_daily_calls',
      'companion_max_usage_percent',
    ])
  })

  it('groups them in the spec sections', () => {
    const sections = [...new Set(SETTINGS.map((s) => s.section))]
    expect(sections).toEqual(['Connection', 'GEX recording', 'Liquidity', 'Candles', 'Logging', 'Trading', 'AI Companion'])
  })
})

describe('normalizeWatchlist', () => {
  it('upper-cases, trims and drops repeats and blanks', () => {
    expect(normalizeWatchlist(' spy, qqq ,SPY,,iwm ')).toEqual(['SPY', 'QQQ', 'IWM'])
  })
  it('empty is an empty list', () => {
    expect(normalizeWatchlist('')).toEqual([])
    expect(normalizeWatchlist(' , ')).toEqual([])
  })
})

describe('parseSetting', () => {
  const ok = (key: SettingKey, text: string) => {
    const r = parseSetting(key, text)
    if (!r.ok) throw new Error(r.error)
    return r.value
  }
  const error = (key: SettingKey, text: string) => {
    const r = parseSetting(key, text)
    return r.ok ? null : r.error
  }

  it('IB host is non-empty text, trimmed', () => {
    expect(ok('ib_host', ' 127.0.0.1 ')).toBe('127.0.0.1')
    expect(error('ib_host', '  ')).toBe('Enter a host')
  })

  it.each([
    ['ib_client_id', 0, 999999],
    ['gex_batch_size', 1, 100],
    ['liq_depth_rows', 1, 50],
    ['candle_history_sessions', 1, 60],
  ] as const)('%s is an integer %i to %i, edges included', (key, min, max) => {
    expect(ok(key, String(min))).toBe(min)
    expect(ok(key, String(max))).toBe(max)
    const message = `Enter a whole number from ${min} to ${max}`
    expect(error(key, String(min - 1))).toBe(message)
    expect(error(key, String(max + 1))).toBe(message)
    expect(error(key, '1.5')).toBe(message)
    expect(error(key, 'abc')).toBe(message)
    expect(error(key, '')).toBe(message)
  })

  it.each([
    ['gex_cycle_seconds', 10, 3600],
    ['gex_batch_timeout', 0.5, 30],
    ['gex_em_multiple', 0.5, 5],
    ['gex_strike_window_pct', 0.5, 20],
    ['liq_sample_seconds', 0.5, 60],
  ] as const)('%s is a number %f to %f, edges included', (key, min, max) => {
    expect(ok(key, String(min))).toBe(min)
    expect(ok(key, String(max))).toBe(max)
    const message = `Enter a number from ${min} to ${max}`
    expect(error(key, String(max + 0.1))).toBe(message)
    expect(error(key, String(min - 0.1))).toBe(message)
    expect(error(key, 'x')).toBe(message)
    expect(error(key, 'NaN')).toBe(message)
    expect(error(key, 'Infinity')).toBe(message)
    expect(error(key, '')).toBe(message)
  })

  it('watchlists are normalized, may be empty, at most 30', () => {
    expect(ok('gex_watchlist', 'spy, qqq')).toEqual(['SPY', 'QQQ'])
    expect(ok('liq_watchlist', '')).toEqual([])
    const thirty = Array.from({ length: 30 }, (_, i) => `T${i}`).join(',')
    expect(ok('gex_watchlist', thirty)).toHaveLength(30)
    expect(error('gex_watchlist', `${thirty},X`)).toBe('At most 30 tickers')
    expect(ok('gex_watchlist', `${thirty},t0`)).toHaveLength(30)
  })

  it('log level is one of four, in any case', () => {
    expect(ok('log_level', 'debug')).toBe('DEBUG')
    expect(ok('log_level', 'ERROR')).toBe('ERROR')
    expect(error('log_level', 'TRACE')).toBe('Choose DEBUG, INFO, WARNING or ERROR')
  })

  it.each(['order_budget_percent', 'daily_loss_percent', 'order_risk_percent', 'opt_risk_percent', 'order_tp_r'] as const)('%s is over 0 up to 100', (key) => {
    expect(ok(key, '0.1')).toBe(0.1)
    expect(ok(key, '100')).toBe(100)
    const message = 'Enter a number over 0, up to 100'
    for (const bad of ['0', '-1', '100.5', 'x', '']) expect(error(key, bad)).toBe(message)
  })

  it.each(['order_sl_percent', 'order_tp_percent'] as const)('%s is from 0 to 100', (key) => {
    expect(ok(key, '0')).toBe(0)
    expect(ok(key, '100')).toBe(100)
    const message = 'Enter a number from 0 to 100'
    for (const bad of ['-0.1', '100.1', 'x', '']) expect(error(key, bad)).toBe(message)
  })

  it('the order type and the contract selection are their choices, in any case', () => {
    expect(ok('order_type', 'mkt')).toBe('MKT')
    expect(ok('order_type', 'LMT')).toBe('LMT')
    expect(error('order_type', 'STP')).toBe('Choose MKT or LMT')
    expect(ok('opt_selection', 'MANUAL')).toBe('manual')
    expect(error('opt_selection', '')).toBe('Choose auto or manual')
    expect(ok('opt_min_volume', '200')).toBe(200)
    expect(error('opt_min_volume', '1.5')).toBe('Enter a whole number from 0 to 1000000')
    expect(error('opt_min_delta', '1.5')).toBe('Enter a number from 0 to 1')
    expect(error('opt_num_strikes', '0')).toBe('Enter a whole number from 1 to 100')
    expect(ok('opt_allow_0dte', 'FALSE')).toBe(false)
    expect(error('opt_allow_0dte', 'maybe')).toBe('Choose true or false')
  })
})

describe('the Trading section', () => {
  it('tells the environment as placeholder, off when a percent is unset', () => {
    expect(envPlaceholder({ order_sl_percent: null }, 'order_sl_percent')).toBe('off')
    expect(envPlaceholder({ order_sl_percent: 20 }, 'order_sl_percent')).toBe('20')
    expect(envPlaceholder({ order_type: 'LMT' }, 'order_type')).toBe('LMT')
  })

  it('a cleared percent is no override, and an invalid one blocks Save', () => {
    const { overrides, errors } = resolveDrafts({ order_sl_percent: '', order_tp_percent: '150', order_type: 'mkt' })
    expect(overrides).toEqual({ order_type: 'MKT' })
    expect(errors).toEqual({ order_tp_percent: 'Enter a number from 0 to 100' })
    expect(sectionsWithErrors(errors)).toEqual(['Trading'])
  })
})

describe('Open options from', () => {
  const setting = SETTINGS.find((s) => s.key === 'opt_order_ticket')!

  it('does not count with the manual contract selection, typed or the environment’s', () => {
    expect(unusedReason(setting, {}, { opt_selection: 'manual' })).toMatch(/always the dialog/)
    expect(unusedReason(setting, { opt_selection: 'manual' }, { opt_selection: 'auto' })).toMatch(/always the dialog/)
    expect(unusedReason(setting, { opt_selection: 'auto' }, { opt_selection: 'manual' })).toBeNull()
    expect(unusedReason(setting, {}, { opt_selection: 'auto' })).toBeNull()
  })

  it('no other setting depends on another', () => {
    expect(SETTINGS.filter((s) => unusedReason(s, { opt_selection: 'manual' }, null)).map((s) => s.key)).toEqual(['opt_order_ticket'])
  })
})

describe('the Trading tabs', () => {
  it('are General, Shares, Futures and Options, each with its fields', () => {
    expect(tabsOf('Trading')).toEqual(['General', 'Shares', 'Futures', 'Options'])
    const keysOf = (tab: string) => SETTINGS.filter((s) => s.section === 'Trading' && s.tab === tab).map((s) => s.key)
    expect(keysOf('General')).toEqual(['daily_loss_percent', 'brake_losing_streak', 'brake_pause_minutes', 'brake_max_opens'])
    expect(keysOf('Shares')).toEqual([
      'order_budget_percent',
      'order_risk_percent',
      'order_ticket',
      'order_type',
      'order_sl_percent',
      'order_tp_percent',
      'order_tp_r',
      'order_outside_rth_offset_percent',
    ])
    expect(keysOf('Futures')).toEqual(['fut_budget_percent', 'fut_risk_percent', 'fut_order_ticket', 'fut_order_type', 'fut_sl_percent', 'fut_tp_percent', 'fut_tp_r'])
    expect(keysOf('Options')).toEqual([
      'opt_budget_percent',
      'opt_risk_percent',
      'opt_order_type',
      'opt_sl_percent',
      'opt_tp_percent',
      'opt_selection',
      'opt_order_ticket',
      'opt_min_volume',
      'opt_min_delta',
      'opt_target_delta',
      'opt_num_strikes',
      'opt_allow_0dte',
      'opt_max_iv_rank',
      'opt_max_iv_hv_ratio',
    ])
  })

  it('belong to Trading alone: no other section has tabs, every Trading field has one', () => {
    expect(tabsOf('Connection')).toEqual([])
    expect(SETTINGS.filter((s) => s.section !== 'Trading').every((s) => s.tab === undefined)).toBe(true)
    expect(SETTINGS.filter((s) => s.section === 'Trading').every((s) => s.tab !== undefined)).toBe(true)
  })

  it('tell the tab of a field and which tabs have a mistake', () => {
    expect(tabOf('opt_sl_percent')).toBe('Options')
    expect(tabOf('ib_host')).toBeUndefined()
    const { errors } = resolveDrafts({ opt_sl_percent: '150', order_tp_percent: '200' })
    expect(tabsWithErrors(errors, 'Trading')).toEqual(['Shares', 'Options'])
    expect(tabsWithErrors(errors, 'Connection')).toEqual([])
  })

  it("keep the options' percents apart from the shares'", () => {
    const { overrides } = resolveDrafts({ opt_budget_percent: '3', order_budget_percent: '' })
    expect(overrides).toEqual({ opt_budget_percent: 3 })
  })
})

describe("the IV filter's caps (spec 36)", () => {
  const value = (key: SettingKey, text: string) => parseSetting(key, text)

  it('takes a rank from 0 to 1 and a ratio over 0, up to 100', () => {
    expect(value('opt_max_iv_rank', '0.7')).toEqual({ ok: true, value: 0.7 })
    expect(value('opt_max_iv_rank', '0')).toEqual({ ok: true, value: 0 })
    expect(value('opt_max_iv_rank', '70')).toEqual({ ok: false, error: 'Enter a number from 0 to 1, or off' })
    expect(value('opt_max_iv_hv_ratio', '1.5')).toEqual({ ok: true, value: 1.5 })
    expect(value('opt_max_iv_hv_ratio', '0')).toEqual({ ok: false, error: 'Enter a number over 0, up to 100, or off' })
  })

  it('are saved, and cleared leave no override', () => {
    const drafts = { opt_max_iv_rank: '0.7', opt_max_iv_hv_ratio: '' }
    expect(resolveDrafts(drafts).overrides).toEqual({ opt_max_iv_rank: 0.7 })
    expect(resolveDrafts({ opt_max_iv_rank: '2' }).errors).toHaveProperty('opt_max_iv_rank')
  })

  it("are disabled over the environment's with off, kept and shown again as off", () => {
    expect(value('opt_max_iv_rank', ' OFF ')).toEqual({ ok: true, value: null })
    const { overrides } = resolveDrafts({ opt_max_iv_rank: 'off', opt_max_iv_hv_ratio: 'off' })
    expect(overrides).toEqual({ opt_max_iv_rank: null, opt_max_iv_hv_ratio: null })
    expect(effectiveOf({ opt_max_iv_rank: 0.7 }, overrides).opt_max_iv_rank).toBeNull()
    expect(draftsOf(overrides)).toEqual({ opt_max_iv_rank: 'off', opt_max_iv_hv_ratio: 'off' })

    const store: Record<string, string> = {}
    stubStorage(store)
    saveSettings(overrides)
    expect(loadSettings()).toEqual(overrides)
  })

  it('are the only fields off is a value of', () => {
    expect(value('opt_min_delta', 'off').ok).toBe(false)
    stubStorage({ [KEY]: JSON.stringify({ version: 1, overrides: { opt_sl_percent: null } }) })
    expect(loadSettings()).toEqual({})
  })
})

describe('effectiveOf', () => {
  const env = { ib_host: '127.0.0.1', gex_watchlist: ['SPY'], gex_batch_size: 80 }
  it('lays overrides over the environment', () => {
    expect(effectiveOf(env, { gex_batch_size: 50 })).toEqual({ ...env, gex_batch_size: 50 })
  })
  it('an empty list is an override, absent is not', () => {
    expect(effectiveOf(env, { gex_watchlist: [] }).gex_watchlist).toEqual([])
    expect(effectiveOf(env, {}).gex_watchlist).toEqual(['SPY'])
  })
  it('does not mutate its arguments', () => {
    const overrides = { ib_host: 'h' }
    effectiveOf(env, overrides)
    expect(env.ib_host).toBe('127.0.0.1')
    expect(overrides).toEqual({ ib_host: 'h' })
  })
})

describe('keeping the overrides', () => {
  it('round-trips', () => {
    const store: Record<string, string> = {}
    stubStorage(store)
    const overrides = { ib_host: 'h', gex_watchlist: [], log_level: 'DEBUG' as const, gex_em_multiple: 1.5 }
    saveSettings(overrides)
    expect(JSON.parse(store[KEY])).toEqual({ version: 1, overrides })
    expect(loadSettings()).toEqual(overrides)
  })

  it('adopts what the backend took by its own route, with nothing left to send', () => {
    const store: Record<string, string> = {}
    stubStorage(store)
    adoptSettings({ ib_host: 'h' })
    expect(JSON.parse(store[KEY])).toEqual({ version: 1, overrides: { ib_host: 'h' } })
    expect(loadSettings()).toEqual({ ib_host: 'h' })
    expect(prefs.isWaiting('settings')).toBe(false)
  })

  it('has none with nothing kept', () => {
    stubStorage({})
    expect(loadSettings()).toEqual({})
  })

  it('has none for a page that keeps nothing, and saving breaks nothing', () => {
    stubStorage('throws')
    expect(loadSettings()).toEqual({})
    expect(() => saveSettings({ ib_host: 'h' })).not.toThrow()
  })

  it.each([
    'not json',
    '[]',
    'null',
    '{"version":2,"overrides":{"ib_host":"h"}}',
    '{"version":1}',
    '{"version":1,"overrides":[1]}',
  ])('has none from damaged %s', (raw) => {
    stubStorage({ [KEY]: raw })
    expect(loadSettings()).toEqual({})
  })

  it('keeps valid fields and drops the rest', () => {
    stubStorage({
      [KEY]: JSON.stringify({
        version: 1,
        overrides: {
          ib_host: 'h',
          ib_client_id: 1000000,
          gex_batch_size: '50',
          gex_cycle_seconds: 30,
          gex_watchlist: ['spy', 'SPY', 'qqq'],
          liq_watchlist: [],
          log_level: 'TRACE',
          api_port: 1,
          db_path: 'x',
          NOPE: 1,
        },
      }),
    })
    expect(loadSettings()).toEqual({
      ib_host: 'h',
      gex_cycle_seconds: 30,
      gex_watchlist: ['SPY', 'QQQ'],
      liq_watchlist: [],
    })
  })
})

describe("the dialog's model", () => {
  it('groups the fields in their sections, in order', () => {
    expect(sections().map((s) => s.name)).toEqual([
      'Connection',
      'GEX recording',
      'Liquidity',
      'Candles',
      'Logging',
      'Trading',
      'AI Companion',
    ])
    expect(sections().flatMap((s) => s.settings)).toHaveLength(51)
  })

  it('writes a value as a control holds it', () => {
    expect(formatSetting(['SPY', 'QQQ'])).toBe('SPY, QQQ')
    expect(formatSetting(5)).toBe('5')
    expect(formatSetting('127.0.0.1')).toBe('127.0.0.1')
    expect(formatSetting([])).toBe('')
  })

  it('shows -- as the environment value without an answer', () => {
    expect(envPlaceholder({ ib_host: 'h' }, 'ib_host')).toBe('h')
    expect(envPlaceholder({}, 'ib_host')).toBe('--')
    expect(envPlaceholder({ gex_watchlist: [] }, 'gex_watchlist')).toBe('none')
    expect(envPlaceholder(null, 'ib_host')).toBe('--')
  })

  it('starts the drafts from the overrides kept', () => {
    expect(draftsOf({ gex_watchlist: ['SPY'], gex_batch_size: 50 })).toEqual({
      gex_watchlist: 'SPY',
      gex_batch_size: '50',
    })
  })

  it('resolves the drafts into overrides', () => {
    const { overrides, errors } = resolveDrafts({ gex_watchlist: 'spy, qqq,spy', gex_batch_size: '50' })
    expect(overrides).toEqual({ gex_watchlist: ['SPY', 'QQQ'], gex_batch_size: 50 })
    expect(errors).toEqual({})
  })

  it('keeps an emptied watchlist as an override of none', () => {
    expect(resolveDrafts({ gex_watchlist: '' }).overrides).toEqual({ gex_watchlist: [] })
  })

  it('reports each invalid field and leaves it out of the overrides', () => {
    const { overrides, errors } = resolveDrafts({ gex_batch_size: '500', ib_client_id: '1.5' })
    expect(overrides).toEqual({})
    expect(Object.keys(errors).sort()).toEqual(['gex_batch_size', 'ib_client_id'])
    expect(errors.gex_batch_size).toBe('Enter a whole number from 1 to 100')
  })

  it('takes a cleared text, number or choice as no override, not an error', () => {
    const { overrides, errors } = resolveDrafts({
      ib_host: '',
      gex_batch_size: ' ',
      gex_cycle_seconds: '',
      log_level: '',
      liq_watchlist: '',
    })
    expect(errors).toEqual({})
    expect(overrides).toEqual({ liq_watchlist: [] })
  })

  it('says which section a field is in', () => {
    expect(sectionOf('gex_batch_size')).toBe('GEX recording')
    expect(sectionOf('log_level')).toBe('Logging')
    expect(sectionOf('nope')).toBeUndefined()
  })

  it('lists the sections with an invalid field in the table order', () => {
    expect(sectionsWithErrors({})).toEqual([])
    expect(sectionsWithErrors({ log_level: 'x', ib_host: 'y' })).toEqual(['Connection', 'Logging'])
  })
})

describe("when a change takes effect", () => {
  it("is at once for every field, never at some later cycle, open or load", () => {
    for (const setting of SETTINGS) expect(setting.effect).not.toMatch(/next/i)
  })

  it("is told by the backend, whose settings message reloads the charts and nothing else does", () => {
    expect(reloadsCharts({ type: "settings" })).toBe(true)
    expect(reloadsCharts({ type: "status" })).toBe(false)
    expect(reloadsCharts({ type: "candle" })).toBe(false)
  })
})

describe("the contract selection's filters", () => {
  it('are checked and saved in manual as in auto', () => {
    for (const opt_selection of ['auto', 'manual']) {
      const { overrides, errors } = resolveDrafts({ opt_selection, opt_min_delta: '9', opt_min_volume: '200' })
      expect(overrides).toEqual({ opt_selection, opt_min_volume: 200 })
      expect(Object.keys(errors)).toEqual(['opt_min_delta'])
    }
  })
})

describe('the pre-market setting', () => {
  const field = SETTINGS.find((s) => s.key === 'premarket_candles')!

  it('is a boolean of the Candles section, with the intervals it works at in its hint', () => {
    expect(field.env).toBe('PREMARKET_CANDLES')
    expect(field.section).toBe('Candles')
    expect(field.kind).toBe('boolean')
    expect(field.label).toBe('Pre-market candles')
    expect(field.hint).toBe('Intraday intervals of 1, 2, 3, 5, 10, 15 and 30 minutes only')
  })

  it('is parsed as true or false', () => {
    expect(parseSetting('premarket_candles', 'TRUE')).toEqual({ ok: true, value: true })
    expect(parseSetting('premarket_candles', 'maybe').ok).toBe(false)
  })

  it('is off with no value anywhere', () => {
    expect(premarketOn({}, {})).toBe(false)
    expect(premarketOn(null, {})).toBe(false)
  })

  it('takes the override over the environment', () => {
    expect(premarketOn({ premarket_candles: true }, {})).toBe(true)
    expect(premarketOn({ premarket_candles: true }, { premarket_candles: false })).toBe(false)
    expect(premarketOn({ premarket_candles: false }, { premarket_candles: true })).toBe(true)
  })

  it('toggles into an override, keeping the others', () => {
    expect(toggledPremarket({}, { gex_batch_size: 5 })).toEqual({ gex_batch_size: 5, premarket_candles: true })
    expect(toggledPremarket({ premarket_candles: true }, {})).toEqual({ premarket_candles: false })
    expect(toggledPremarket(null, { premarket_candles: true })).toEqual({ premarket_candles: false })
  })
})

describe('Open shares from', () => {
  it('is Dialog or Chart, in Trading, Shares', () => {
    const setting = SETTINGS.find((s) => s.key === 'order_ticket')!
    expect([setting.label, setting.section, setting.tab, setting.env]).toEqual(['Open shares from', 'Trading', 'Shares', 'ORDER_TICKET'])
    expect(setting.options?.map((option) => optionLabel(setting, option))).toEqual(['Dialog', 'Chart'])
    expect(parseSetting('order_ticket', 'Chart')).toEqual({ ok: true, value: 'chart' })
    expect(parseSetting('order_ticket', 'modal')).toEqual({ ok: false, error: 'Choose Dialog or Chart' })
  })

  it('leaves the other choices named as they are', () => {
    expect(optionLabel(SETTINGS.find((s) => s.key === 'order_type')!, 'MKT')).toBe('MKT')
  })
})
