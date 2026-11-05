import { afterEach, describe, expect, test, vi } from 'vitest'
import {
  accountNotices,
  accountSummary,
  clampDrawerHeight,
  DEFAULT_DRAWER,
  drawerOf,
  formatMoney,
  formatPnl,
  loadDrawer,
  MIN_DRAWER_HEIGHT,
  pnlTone,
  saveDrawer,
} from './account.ts'
import type { AccountMessage } from './types.ts'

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

describe('formatMoney', () => {
  test('is whole dollars with thousands separators', () => {
    expect(formatMoney(2576.4)).toBe('$2,576')
    expect(formatMoney(17175.1)).toBe('$17,175')
    expect(formatMoney(129)).toBe('$129')
    expect(formatMoney(0)).toBe('$0')
  })

  test('rounds to the nearest dollar', () => {
    expect(formatMoney(2576.5)).toBe('$2,577')
    expect(formatMoney(2576.49)).toBe('$2,576')
  })

  test('has a true minus for a debit', () => {
    expect(formatMoney(-1234.56)).toBe('−$1,235')
  })

  test('is -- where IB sent none, never $0', () => {
    expect(formatMoney(null)).toBe('--')
  })
})

describe('formatPnl', () => {
  test('is signed with two decimals and its % of the equity the day started with', () => {
    expect(formatPnl(25.76, 1.00994)).toBe('+$25.76 (1.01%)')
    expect(formatPnl(0, 0)).toBe('+$0.00 (0.00%)')
  })

  test('has a true minus on a loss, in the amount and in the %', () => {
    expect(formatPnl(-12.5, -0.4851)).toBe('−$12.50 (−0.49%)')
  })

  test('is a loss too small to show as zero, with no minus', () => {
    expect(formatPnl(-0.001, -0.0001)).toBe('+$0.00 (0.00%)')
  })

  test('has thousands separators', () => {
    expect(formatPnl(1234.5, 3.2)).toBe('+$1,234.50 (3.20%)')
  })

  test('is the amount alone while the % is unknown', () => {
    expect(formatPnl(25.76, null)).toBe('+$25.76')
  })

  test('is -- where IB sent no P&L', () => {
    expect(formatPnl(null, null)).toBe('--')
  })
})

describe('pnlTone', () => {
  test('is positive, negative, or neither for zero (as shown) and unknown', () => {
    expect(pnlTone(25.76)).toBe('positive')
    expect(pnlTone(-12.5)).toBe('negative')
    expect(pnlTone(0)).toBe('neutral')
    expect(pnlTone(0.004)).toBe('neutral')
    expect(pnlTone(-0.004)).toBe('neutral')
    expect(pnlTone(null)).toBe('neutral')
  })
})

// What IB sent of a paper account
const PAPER: Extract<AccountMessage, { available: true }> = {
  type: 'account',
  available: true,
  stale: false,
  account: 'DU815011',
  mode: 'paper',
  accounts: 1,
  currency: 'USD',
  net_liquidation: 2576.4,
  cash: 2576.4,
  buying_power: 17175.1,
  daily_pnl: 0,
  daily_pnl_pct: 0,
}

describe('accountSummary', () => {
  test('is the account, its net liquidation and its P&L of the day', () => {
    expect(accountSummary(PAPER)).toBe('Account DU815011 · Net Liq $2,576 · P&L +$0.00')
  })

  test('has -- for what IB sent none of', () => {
    expect(accountSummary({ ...PAPER, net_liquidation: null, daily_pnl: null })).toBe(
      'Account DU815011 · Net Liq -- · P&L --',
    )
  })

  test('says it is stale while IB is down', () => {
    expect(accountSummary({ ...PAPER, stale: true, daily_pnl: -12.5 })).toBe(
      'Account DU815011 · Net Liq $2,576 · P&L −$12.50 · stale',
    )
  })

  test('says IB has no account to read', () => {
    const none: AccountMessage = { type: 'account', available: false, stale: false, account: null }
    expect(accountSummary(none)).toBe('Account data unavailable')
  })

  test('says there is no data before the backend has any', () => {
    expect(accountSummary(null)).toBe('Account · no data')
  })
})

describe('accountNotices', () => {
  test('are none for an account read as it is', () => {
    expect(accountNotices(PAPER)).toEqual([])
    expect(accountNotices(null)).toEqual([])
  })

  test('say the values are the last heard while IB is down', () => {
    expect(accountNotices({ ...PAPER, stale: true })).toEqual([
      'stale: showing the last values heard',
    ])
  })

  test('say which of several accounts is shown', () => {
    expect(accountNotices({ ...PAPER, accounts: 2 })).toEqual([
      'IB manages 2 accounts: showing the first',
    ])
  })
})

describe('clampDrawerHeight', () => {
  test('keeps a height that fits', () => {
    expect(clampDrawerHeight(240, 900)).toBe(240)
  })

  test('is at most half the window', () => {
    expect(clampDrawerHeight(700, 900)).toBe(450)
    expect(clampDrawerHeight(450, 900)).toBe(450)
  })

  test('is at least what shows the header and a row', () => {
    expect(clampDrawerHeight(20, 900)).toBe(MIN_DRAWER_HEIGHT)
  })

  test('is that least in a window too short for half of it', () => {
    expect(clampDrawerHeight(300, 160)).toBe(MIN_DRAWER_HEIGHT)
  })

  test('is a whole number of pixels', () => {
    expect(clampDrawerHeight(240.6, 900)).toBe(241)
  })
})

describe('the drawer kept in the browser', () => {
  test('is closed, at its default height, with nothing kept', () => {
    stubStorage({})
    expect(loadDrawer()).toEqual(DEFAULT_DRAWER)
    expect(DEFAULT_DRAWER.open).toBe(false)
  })

  test('comes back as it was left', () => {
    stubStorage({})
    saveDrawer({ open: true, height: 310 })
    expect(loadDrawer()).toEqual({ open: true, height: 310 })
  })

  test('is read field by field: one that is not valid is as at first', () => {
    expect(drawerOf({ open: 'yes', height: 310 })).toEqual({ open: false, height: 310 })
    expect(drawerOf({ open: true, height: 'tall' })).toEqual({
      open: true,
      height: DEFAULT_DRAWER.height,
    })
    expect(drawerOf({ open: true, height: -5 }).height).toBe(DEFAULT_DRAWER.height)
    expect(drawerOf({ open: true, height: NaN }).height).toBe(DEFAULT_DRAWER.height)
    expect(drawerOf({ open: true })).toEqual({ open: true, height: DEFAULT_DRAWER.height })
  })

  test('is as at first if what was kept is not a drawer, or not even JSON', () => {
    for (const kept of ['null', '3', '"open"', '[true]', '{oops']) {
      stubStorage({ 'trade-gamma.account': kept })
      expect(loadDrawer()).toEqual(DEFAULT_DRAWER)
    }
  })

  test('is as at first where the browser keeps nothing, and keeping it fails quietly', () => {
    stubStorage('throws')
    expect(loadDrawer()).toEqual(DEFAULT_DRAWER)
    expect(() => saveDrawer({ open: true, height: 310 })).not.toThrow()
  })
})
