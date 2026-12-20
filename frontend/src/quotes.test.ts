import { describe, expect, test } from 'vitest'
import {
  changeOf,
  formatChange,
  formatChangePercent,
  formatLast,
  isStale,
  NO_SUBSCRIPTION_TITLE,
  quoteNotice,
  quoteTitle,
  quoteTone,
  WATCH_WATCHLIST_MESSAGE,
  UNWATCH_WATCHLIST_MESSAGE,
  watchMessage,
  type Quote,
} from './quotes.ts'

const quote = (last: number | null, prev_close: number | null): Quote => ({
  symbol: 'SPY',
  last,
  prev_close,
  subscribed: true,
})

describe('formatLast', () => {
  test('two decimals in en-US, -- where there is none', () => {
    expect(formatLast(quote(1763.5, 760))).toBe('1,763.50')
    expect(formatLast(quote(null, 760))).toBe('--')
  })
})

describe('the row of a future', () => {
  const future: Quote = { symbol: 'MNQ1!', last: 25000.25, prev_close: 24900, subscribed: true }

  test('shows its price and its change from the previous close like a stock', () => {
    expect(formatLast(future)).toBe('25,000.25')
    expect(formatChange(future)).toBe('+100.25')
    expect(formatChangePercent(future)).toBe('+0.40%')
    expect(quoteTone(future)).toBe('positive')
  })
})

describe('changeOf', () => {
  test('is the last minus the previous close and its share of that close', () => {
    const found = changeOf(quote(763.5, 750))
    expect(found?.change).toBeCloseTo(13.5)
    expect(found?.percent).toBeCloseTo(1.8)
  })

  test('is unknown without both prices, or over a close of zero', () => {
    expect(changeOf(quote(null, 750))).toBeNull()
    expect(changeOf(quote(763.5, null))).toBeNull()
    expect(changeOf(quote(763.5, 0))).toBeNull()
  })
})

describe('formatChange and formatChangePercent', () => {
  test('are signed with two decimals, a true minus for a fall', () => {
    expect(formatChange(quote(763.5, 750))).toBe('+13.50')
    expect(formatChangePercent(quote(763.5, 750))).toBe('+1.80%')
    expect(formatChange(quote(740, 750))).toBe('−10.00')
    expect(formatChangePercent(quote(740, 750))).toBe('−1.33%')
  })

  test('have no sign for zero as shown, and no minus for a fall too small to show', () => {
    expect(formatChange(quote(750, 750))).toBe('0.00')
    expect(formatChangePercent(quote(750, 750))).toBe('0.00%')
    expect(formatChange(quote(749.999, 750))).toBe('0.00')
    expect(formatChangePercent(quote(749.9999, 750))).toBe('0.00%')
  })

  test('are -- where unknown', () => {
    expect(formatChange(quote(null, 750))).toBe('--')
    expect(formatChangePercent(quote(763.5, null))).toBe('--')
  })
})

describe('quoteTone', () => {
  test('is positive, negative, or none for zero as shown or unknown', () => {
    expect(quoteTone(quote(763.5, 750))).toBe('positive')
    expect(quoteTone(quote(740, 750))).toBe('negative')
    expect(quoteTone(quote(750.001, 750))).toBe('neutral')
    expect(quoteTone(quote(null, 750))).toBe('neutral')
  })
})

describe('watchMessage', () => {
  test('asks to watch the watchlist while the sidebar is open, to stop when it is not', () => {
    expect(watchMessage(true)).toBe(WATCH_WATCHLIST_MESSAGE)
    expect(watchMessage(false)).toBe(UNWATCH_WATCHLIST_MESSAGE)
    expect(JSON.parse(WATCH_WATCHLIST_MESSAGE)).toEqual({ type: 'watch_watchlist' })
    expect(JSON.parse(UNWATCH_WATCHLIST_MESSAGE)).toEqual({ type: 'unwatch_watchlist' })
  })
})

describe('failure states', () => {
  const refused: Quote = { symbol: 'SPX', last: 5000, prev_close: 4990, subscribed: false }

  test('a symbol IB refused shows -- and no tone, with its tooltip', () => {
    expect(formatLast(refused)).toBe('--')
    expect(formatChange(refused)).toBe('--')
    expect(formatChangePercent(refused)).toBe('--')
    expect(quoteTone(refused)).toBe('neutral')
    expect(quoteTitle(refused)).toBe('No market data subscription')
    expect(NO_SUBSCRIPTION_TITLE).toBe('No market data subscription')
  })

  test('a quote IB did not refuse has no tooltip', () => {
    expect(quoteTitle({ ...refused, subscribed: true })).toBeUndefined()
  })

  test('the quotes are stale when the backend says so or is gone', () => {
    expect(isStale(false, 'active')).toBe(false)
    expect(isStale(true, 'active')).toBe(true)
    expect(isStale(false, 'no-backend')).toBe(true)
    expect(isStale(false, 'ib-disconnected')).toBe(false)
  })

  test('the notice appears only while stale', () => {
    expect(quoteNotice(true)).toBe('stale: showing the last values heard')
    expect(quoteNotice(false)).toBeNull()
  })
})
