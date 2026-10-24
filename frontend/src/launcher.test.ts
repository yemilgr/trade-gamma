import { describe, expect, test } from 'vitest'
import { initialSelection, move, remember, rows, typedTicker, type Ticker } from './launcher.ts'

const SPY: Ticker = { symbol: 'SPY', name: 'SPDR S&P 500 ETF Trust', kind: 'stock', exchange: 'ARCA' }
const QQQ: Ticker = { symbol: 'QQQ', name: 'Invesco QQQ Trust', kind: 'stock', exchange: 'NASDAQ' }

// A stock with no name or exchange known, like one typed in
function stock(symbol: string): Ticker {
  return { symbol, name: null, kind: 'stock', exchange: null }
}

describe('remember', () => {
  test('puts the ticker loaded first', () => {
    expect(remember([SPY], QQQ)).toEqual([QQQ, SPY])
  })

  test('moves a ticker loaded again to the front, once', () => {
    expect(remember([QQQ, SPY], SPY)).toEqual([SPY, QQQ])
  })

  test('keeps the 8 most recent', () => {
    const eight = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].map(stock)
    expect(remember(eight, SPY).map((recent) => recent.symbol)).toEqual([
      'SPY', 'A', 'B', 'C', 'D', 'E', 'F', 'G',
    ])
  })

  test('keeps the name and exchange a ticker typed in again had', () => {
    expect(remember([QQQ, SPY], stock('SPY'))).toEqual([SPY, QQQ])
  })
})

describe('rows', () => {
  test('are every recent ticker under RECIENTES with nothing typed', () => {
    expect(rows('', [QQQ, SPY])).toEqual([
      { type: 'heading', label: 'RECIENTES' },
      { type: 'ticker', ticker: QQQ },
      { type: 'ticker', ticker: SPY },
    ])
  })

  test('are the recent tickers whose symbol starts with what is typed', () => {
    expect(rows(' qqq ', [QQQ, SPY])).toEqual([
      { type: 'heading', label: 'RECIENTES' },
      { type: 'ticker', ticker: QQQ },
    ])
  })

  test('end with what is typed, to load, while no row has that symbol', () => {
    expect(rows('q', [QQQ, SPY])).toEqual([
      { type: 'heading', label: 'RECIENTES' },
      { type: 'ticker', ticker: QQQ },
      { type: 'typed', symbol: 'Q' },
    ])
  })

  test('are the recent tickers whose name has what is typed in it', () => {
    expect(rows('s&p', [QQQ, SPY, stock('AAPL')])).toEqual([
      { type: 'heading', label: 'RECIENTES' },
      { type: 'ticker', ticker: SPY },
      { type: 'typed', symbol: 'S&P' },
    ])
  })

  test('leave out RECIENTES with no recent ticker that matches', () => {
    expect(rows('', [])).toEqual([])
    expect(rows('aapl', [QQQ, SPY])).toEqual([{ type: 'typed', symbol: 'AAPL' }])
  })
})

describe('initialSelection', () => {
  test('is the row whose symbol is what is typed', () => {
    const shown = rows('spy', [stock('SPYG'), SPY])
    expect(shown[initialSelection('spy', shown)!]).toEqual({ type: 'ticker', ticker: SPY })
  })

  test('is the first row past the headings with no symbol typed in full', () => {
    expect(initialSelection('', rows('', [QQQ, SPY]))).toBe(1)
    expect(initialSelection('aapl', rows('aapl', [QQQ]))).toBe(0)
  })

  test('is none with no rows', () => {
    expect(initialSelection('', [])).toBeNull()
  })
})

describe('move', () => {
  // RECIENTES, QQQ and SPY
  const shown = rows('', [QQQ, SPY])

  test('goes to the next row down or up', () => {
    expect(move(shown, 1, 1)).toBe(2)
    expect(move(shown, 2, -1)).toBe(1)
  })

  test('stays on the last row down and on the first up, past the heading', () => {
    expect(move(shown, 2, 1)).toBe(2)
    expect(move(shown, 1, -1)).toBe(1)
  })
})

describe('typedTicker', () => {
  test('is a stock with nothing known but its symbol', () => {
    expect(typedTicker('AAPL')).toEqual(stock('AAPL'))
  })

  test('is an index, with its name, for SPX, NDX and RUT', () => {
    expect(typedTicker('SPX')).toEqual({ symbol: 'SPX', name: 'S&P 500', kind: 'index', exchange: 'CBOE' })
    expect(typedTicker('RUT')).toMatchObject({ name: 'Russell 2000', kind: 'index' })
  })
})
