import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  effectiveOf,
  loadSettings,
  normalizeWatchlist,
  parseSetting,
  saveSettings,
  SETTINGS,
  type SettingKey,
} from './settings.ts'

afterEach(() => vi.unstubAllGlobals())

// A localStorage that keeps what it's given, or throws as a private window's may
function stubStorage(store: Record<string, string> | 'throws') {
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => {
      if (store === 'throws') throw new Error('denied')
      return store[key] ?? null
    },
    setItem: (key: string, value: string) => {
      if (store === 'throws') throw new Error('denied')
      store[key] = value
    },
  })
}

const KEY = 'trade-gamma.settings'

describe('the table', () => {
  it("has the spec's fields in order, never API_PORT nor GEX_DB_PATH", () => {
    expect(SETTINGS.map((s) => s.key)).toEqual([
      'IB_HOST',
      'IB_CLIENT_ID',
      'GEX_WATCHLIST',
      'GEX_CYCLE_SECONDS',
      'GEX_BATCH_SIZE',
      'GEX_BATCH_TIMEOUT',
      'GEX_EM_MULTIPLE',
      'GEX_STRIKE_WINDOW_PCT',
      'LIQ_WATCHLIST',
      'LIQ_DEPTH_ROWS',
      'LIQ_SAMPLE_SECONDS',
      'CANDLE_HISTORY_SESSIONS',
      'LOG_LEVEL',
    ])
  })

  it('groups them in the spec sections', () => {
    const sections = [...new Set(SETTINGS.map((s) => s.section))]
    expect(sections).toEqual(['Connection', 'GEX recording', 'Liquidity', 'Candles', 'Logging'])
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
    expect(ok('IB_HOST', ' 127.0.0.1 ')).toBe('127.0.0.1')
    expect(error('IB_HOST', '  ')).toBe('Enter a host')
  })

  it.each([
    ['IB_CLIENT_ID', 0, 999999],
    ['GEX_BATCH_SIZE', 1, 100],
    ['LIQ_DEPTH_ROWS', 1, 50],
    ['CANDLE_HISTORY_SESSIONS', 1, 60],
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
    ['GEX_CYCLE_SECONDS', 10, 3600],
    ['GEX_BATCH_TIMEOUT', 0.5, 30],
    ['GEX_EM_MULTIPLE', 0.5, 5],
    ['GEX_STRIKE_WINDOW_PCT', 0.5, 20],
    ['LIQ_SAMPLE_SECONDS', 0.5, 60],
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
    expect(ok('GEX_WATCHLIST', 'spy, qqq')).toEqual(['SPY', 'QQQ'])
    expect(ok('LIQ_WATCHLIST', '')).toEqual([])
    const thirty = Array.from({ length: 30 }, (_, i) => `T${i}`).join(',')
    expect(ok('GEX_WATCHLIST', thirty)).toHaveLength(30)
    expect(error('GEX_WATCHLIST', `${thirty},X`)).toBe('At most 30 tickers')
    expect(ok('GEX_WATCHLIST', `${thirty},t0`)).toHaveLength(30)
  })

  it('log level is one of four, in any case', () => {
    expect(ok('LOG_LEVEL', 'debug')).toBe('DEBUG')
    expect(ok('LOG_LEVEL', 'ERROR')).toBe('ERROR')
    expect(error('LOG_LEVEL', 'TRACE')).toBe('Choose DEBUG, INFO, WARNING or ERROR')
  })
})

describe('effectiveOf', () => {
  const env = { IB_HOST: '127.0.0.1', GEX_WATCHLIST: ['SPY'], GEX_BATCH_SIZE: 80 }
  it('lays overrides over the environment', () => {
    expect(effectiveOf(env, { GEX_BATCH_SIZE: 50 })).toEqual({ ...env, GEX_BATCH_SIZE: 50 })
  })
  it('an empty list is an override, absent is not', () => {
    expect(effectiveOf(env, { GEX_WATCHLIST: [] }).GEX_WATCHLIST).toEqual([])
    expect(effectiveOf(env, {}).GEX_WATCHLIST).toEqual(['SPY'])
  })
  it('does not mutate its arguments', () => {
    const overrides = { IB_HOST: 'h' }
    effectiveOf(env, overrides)
    expect(env.IB_HOST).toBe('127.0.0.1')
    expect(overrides).toEqual({ IB_HOST: 'h' })
  })
})

describe('keeping the overrides', () => {
  it('round-trips', () => {
    const store: Record<string, string> = {}
    stubStorage(store)
    const overrides = { IB_HOST: 'h', GEX_WATCHLIST: [], LOG_LEVEL: 'DEBUG' as const, GEX_EM_MULTIPLE: 1.5 }
    saveSettings(overrides)
    expect(JSON.parse(store[KEY])).toEqual({ version: 1, overrides })
    expect(loadSettings()).toEqual(overrides)
  })

  it('has none with nothing kept', () => {
    stubStorage({})
    expect(loadSettings()).toEqual({})
  })

  it('has none when storage throws, and saving does not', () => {
    stubStorage('throws')
    expect(loadSettings()).toEqual({})
    expect(() => saveSettings({ IB_HOST: 'h' })).not.toThrow()
  })

  it.each([
    'not json',
    '[]',
    'null',
    '{"version":2,"overrides":{"IB_HOST":"h"}}',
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
          IB_HOST: 'h',
          IB_CLIENT_ID: 1000000,
          GEX_BATCH_SIZE: '50',
          GEX_CYCLE_SECONDS: 30,
          GEX_WATCHLIST: ['spy', 'SPY', 'qqq'],
          LIQ_WATCHLIST: [],
          LOG_LEVEL: 'TRACE',
          API_PORT: 1,
          GEX_DB_PATH: 'x',
          NOPE: 1,
        },
      }),
    })
    expect(loadSettings()).toEqual({
      IB_HOST: 'h',
      GEX_CYCLE_SECONDS: 30,
      GEX_WATCHLIST: ['SPY', 'QQQ'],
      LIQ_WATCHLIST: [],
    })
  })
})
