import { describe, expect, test } from 'vitest'
import {
  initialSelection,
  move,
  remember,
  rows,
  tabAfter,
  TABS,
  typedTicker,
  type SearchState,
  type Ticker,
} from './launcher.ts'

const SPY: Ticker = { symbol: 'SPY', name: 'SPDR S&P 500 ETF Trust', kind: 'stock', exchange: 'ARCA' }
const QQQ: Ticker = { symbol: 'QQQ', name: 'Invesco QQQ Trust', kind: 'stock', exchange: 'NASDAQ' }

const AAPL: Ticker = { symbol: 'AAPL', name: 'APPLE INC', kind: 'stock', exchange: 'NASDAQ' }

// Nothing asked of IB, as with nothing typed
const IDLE: SearchState = { state: 'idle' }

// IB's answer: these tickers
function found(...matches: Ticker[]): SearchState {
  return { state: 'done', matches }
}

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
  test('are every recent ticker under RECENT with nothing typed', () => {
    expect(rows('', [QQQ, SPY], IDLE)).toEqual([
      { type: 'heading', label: 'RECENT' },
      { type: 'ticker', ticker: QQQ },
      { type: 'ticker', ticker: SPY },
    ])
  })

  test('are the recent tickers whose symbol starts with what is typed', () => {
    expect(rows(' qqq ', [QQQ, SPY], IDLE)).toEqual([
      { type: 'heading', label: 'RECENT' },
      { type: 'ticker', ticker: QQQ },
    ])
  })

  test('end with what is typed, to load, while no row has that symbol', () => {
    expect(rows('q', [QQQ, SPY], IDLE)).toEqual([
      { type: 'heading', label: 'RECENT' },
      { type: 'ticker', ticker: QQQ },
      { type: 'typed', symbol: 'Q' },
    ])
  })

  test('are the recent tickers whose name has what is typed in it', () => {
    expect(rows('s&p', [QQQ, SPY, stock('AAPL')], IDLE)).toEqual([
      { type: 'heading', label: 'RECENT' },
      { type: 'ticker', ticker: SPY },
      { type: 'typed', symbol: 'S&P' },
    ])
  })

  test('list what IB finds under RESULTS, but for the recent tickers listed', () => {
    expect(rows('a', [QQQ, stock('AA')], found(stock('AA'), AAPL))).toEqual([
      { type: 'heading', label: 'RECENT' },
      { type: 'ticker', ticker: stock('AA') },
      { type: 'heading', label: 'RESULTS (1)' },
      { type: 'ticker', ticker: AAPL },
      { type: 'typed', symbol: 'A' },
    ])
  })

  test('say IB is being asked under RESULTS, with the recent tickers still there', () => {
    expect(rows('q', [QQQ], { state: 'pending' })).toEqual([
      { type: 'heading', label: 'RECENT' },
      { type: 'ticker', ticker: QQQ },
      { type: 'heading', label: 'RESULTS' },
      { type: 'notice', text: 'searching…' },
      { type: 'typed', symbol: 'Q' },
    ])
  })

  test('say why IB could not be asked under RESULTS, with the recent tickers still there', () => {
    expect(rows('q', [QQQ], { state: 'failed', reason: 'IB desconectado' })).toEqual([
      { type: 'heading', label: 'RECENT' },
      { type: 'ticker', ticker: QQQ },
      { type: 'heading', label: 'RESULTS' },
      { type: 'notice', text: 'IB desconectado' },
      { type: 'typed', symbol: 'Q' },
    ])
  })

  test('name the recent tickers with no name after what IB finds', () => {
    expect(rows('aapl', [stock('AAPL')], found(AAPL))).toEqual([
      { type: 'heading', label: 'RECENT' },
      { type: 'ticker', ticker: AAPL },
    ])
  })

  test('leave out RESULTS when IB finds nothing new', () => {
    expect(rows('qqq', [QQQ], found())).toEqual([
      { type: 'heading', label: 'RECENT' },
      { type: 'ticker', ticker: QQQ },
    ])
    expect(rows('qqq', [QQQ], found(QQQ))).toEqual(rows('qqq', [QQQ], found()))
  })

  test('leave out RECENT with no recent ticker that matches', () => {
    expect(rows('', [], IDLE)).toEqual([])
    expect(rows('aapl', [QQQ, SPY], IDLE)).toEqual([{ type: 'typed', symbol: 'AAPL' }])
  })
})

describe('initialSelection', () => {
  test('is the row whose symbol is what is typed', () => {
    const shown = rows('spy', [stock('SPYG'), SPY], IDLE)
    expect(shown[initialSelection('spy', shown)!]).toEqual({ type: 'ticker', ticker: SPY })
  })

  test('is the first row past the headings with no symbol typed in full', () => {
    expect(initialSelection('', rows('', [QQQ, SPY], IDLE))).toBe(1)
    expect(initialSelection('aapl', rows('aapl', [QQQ], IDLE))).toBe(0)
  })

  test('is past the notice of a search in progress', () => {
    expect(initialSelection('zz', rows('zz', [], { state: 'pending' }))).toBe(2)
  })

  test('is the result whose symbol is what is typed', () => {
    const shown = rows('aapl', [QQQ], found(AAPL))
    expect(shown[initialSelection('aapl', shown)!]).toEqual({ type: 'ticker', ticker: AAPL })
  })

  test('is none with no rows', () => {
    expect(initialSelection('', [])).toBeNull()
  })
})

describe('move', () => {
  // RECENT, QQQ and SPY
  const shown = rows('', [QQQ, SPY], IDLE)

  test('goes to the next row down or up', () => {
    expect(move(shown, 1, 1)).toBe(2)
    expect(move(shown, 2, -1)).toBe(1)
  })

  test('stays on the last row down and on the first up, past the heading', () => {
    expect(move(shown, 2, 1)).toBe(2)
    expect(move(shown, 1, -1)).toBe(1)
  })

  test('goes from one section to the next past its heading, and past a notice', () => {
    // RECENT, AA, RESULTS (1), AAPL, and what's typed
    expect(move(rows('a', [stock('AA')], found(AAPL)), 1, 1)).toBe(3)
    // RECENT, QQQ, RESULTS, searching…, and what's typed
    expect(move(rows('q', [QQQ], { state: 'pending' }), 1, 1)).toBe(4)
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

const SPX: Ticker = { symbol: 'SPX', name: 'S&P 500', kind: 'index', exchange: 'CBOE' }
const NDX: Ticker = { symbol: 'NDX', name: 'Nasdaq 100', kind: 'index', exchange: 'NASDAQ' }

describe('rows by tab', () => {
  const recents = [SPX, QQQ]

  test('All lists what it listed before the tabs', () => {
    expect(rows('', recents, IDLE, 'all')).toEqual(rows('', recents, IDLE))
    expect(rows('', recents, IDLE, 'all')).toEqual([
      { type: 'heading', label: 'RECENT' },
      { type: 'ticker', ticker: SPX },
      { type: 'ticker', ticker: QQQ },
    ])
  })

  test('Stocks lists only stocks and ETFs, in Recent and in Results', () => {
    expect(rows('', recents, IDLE, 'stocks')).toEqual([
      { type: 'heading', label: 'RECENT' },
      { type: 'ticker', ticker: QQQ },
    ])
    expect(rows('n', [], found(NDX, QQQ), 'stocks')).toEqual([
      { type: 'heading', label: 'RESULTS (1)' },
      { type: 'ticker', ticker: QQQ },
      { type: 'typed', symbol: 'N' },
    ])
  })

  test('Indices lists only indices, in Recent and in Results', () => {
    expect(rows('', recents, IDLE, 'indices')).toEqual([
      { type: 'heading', label: 'RECENT' },
      { type: 'ticker', ticker: SPX },
    ])
    expect(rows('n', [], found(NDX, QQQ), 'indices')).toEqual([
      { type: 'heading', label: 'RESULTS (1)' },
      { type: 'ticker', ticker: NDX },
    ])
  })

  test('leave out a heading with nothing under it', () => {
    expect(rows('', [QQQ], IDLE, 'indices')).toEqual([])
    expect(rows('q', [QQQ], found(QQQ), 'indices')).not.toContainEqual({
      type: 'heading',
      label: 'RECENT',
    })
  })

  test('say there is no match in a tab with none, once the search has answered', () => {
    expect(rows('aapl', [], found(AAPL), 'indices')).toEqual([{ type: 'notice', text: 'No matches' }])
  })

  test('say what they say today while the search runs or has failed', () => {
    expect(rows('aapl', [], { state: 'pending' }, 'indices')).toEqual([
      { type: 'heading', label: 'RESULTS' },
      { type: 'notice', text: 'searching…' },
    ])
    expect(rows('aapl', [], { state: 'failed', reason: 'down' }, 'indices')).toEqual([
      { type: 'heading', label: 'RESULTS' },
      { type: 'notice', text: 'down' },
    ])
  })

  test('offer what is typed as today, but in Indices only for an index', () => {
    expect(rows('aapl', [], IDLE, 'stocks')).toEqual([{ type: 'typed', symbol: 'AAPL' }])
    expect(rows('aapl', [], IDLE, 'all')).toEqual([{ type: 'typed', symbol: 'AAPL' }])
    expect(rows('spx', [], IDLE, 'indices')).toEqual([{ type: 'typed', symbol: 'SPX' }])
    expect(rows('spx', [], IDLE, 'indices').some((row) => row.type === 'typed')).toBe(true)
    expect(rows('aapl', [], { state: 'pending' }, 'indices').some((row) => row.type === 'typed')).toBe(false)
  })

  test('select the first row that loads something on a change of tab', () => {
    const all = rows('', recents, IDLE, 'all')
    const indices = rows('', recents, IDLE, 'indices')
    expect(initialSelection('', all)).toBe(1)
    expect(indices[initialSelection('', indices)!]).toEqual({ type: 'ticker', ticker: SPX })
    expect(initialSelection('aapl', rows('aapl', [], found(AAPL), 'indices'))).toBeNull()
  })

  test('the arrow keys move through the rows of the tab only', () => {
    const shown = rows('', [SPX, QQQ, NDX], IDLE, 'stocks')
    expect(move(shown, 1, 1)).toBe(1)
  })
})

describe('tabAfter', () => {
  test('cycles forward and back, All to Indices on a step back', () => {
    expect(tabAfter('all', 1)).toBe('stocks')
    expect(tabAfter('stocks', 1)).toBe('futures')
    expect(tabAfter('indices', 1)).toBe('all')
    expect(tabAfter('all', -1)).toBe('indices')
  })
})

const MNQ: Ticker = { symbol: 'MNQ1!', name: 'Micro E-Mini Nasdaq-100 Index', kind: 'future', exchange: 'CME' }
const ES_STOCK: Ticker = { symbol: 'ES', name: 'EVERSOURCE ENERGY', kind: 'stock', exchange: 'NYSE' }
const ES_FUTURE: Ticker = { symbol: 'ES1!', name: 'E-mini S&P 500', kind: 'future', exchange: 'CME' }

describe('futures in the launcher (spec 71)', () => {
  test('the tabs are All, Stocks, Futures and Indices, in that order', () => {
    expect(TABS.map((tab) => tab.label)).toEqual(['All', 'Stocks', 'Futures', 'Indices'])
    expect(tabAfter('stocks', 1)).toBe('futures')
    expect(tabAfter('futures', 1)).toBe('indices')
    expect(tabAfter('futures', -1)).toBe('stocks')
  })

  test('All lists futures with the stocks and the indices', () => {
    expect(rows('es', [], found(ES_STOCK, ES_FUTURE), 'all')).toEqual([
      { type: 'heading', label: 'RESULTS (2)' },
      { type: 'ticker', ticker: ES_STOCK },
      { type: 'ticker', ticker: ES_FUTURE },
    ])
  })

  test('Futures lists only futures, in Recent and in Results', () => {
    expect(rows('es', [MNQ, QQQ], found(ES_STOCK, ES_FUTURE), 'futures')).toEqual([
      { type: 'heading', label: 'RESULTS (1)' },
      { type: 'ticker', ticker: ES_FUTURE },
    ])
    expect(rows('', [MNQ, QQQ], IDLE, 'futures')).toEqual([
      { type: 'heading', label: 'RECENT' },
      { type: 'ticker', ticker: MNQ },
    ])
  })

  test('Stocks and Indices leave the futures out', () => {
    expect(rows('', [MNQ, QQQ], IDLE, 'stocks')).toEqual([
      { type: 'heading', label: 'RECENT' },
      { type: 'ticker', ticker: QQQ },
    ])
    expect(rows('', [MNQ, SPX], IDLE, 'indices')).toEqual([
      { type: 'heading', label: 'RECENT' },
      { type: 'ticker', ticker: SPX },
    ])
  })

  test('a root typed in Futures offers its continuous future to load', () => {
    expect(rows('mnq', [], found(), 'futures')).toEqual([{ type: 'typed', symbol: 'MNQ1!' }])
    expect(typedTicker('MNQ1!')).toEqual({ symbol: 'MNQ1!', name: null, kind: 'future', exchange: null })
  })

  test('Enter on a root typed in Futures selects the future IB found, with no second row for it', () => {
    const shown = rows('mnq', [], found(MNQ), 'futures')
    expect(shown).toEqual([
      { type: 'heading', label: 'RESULTS (1)' },
      { type: 'ticker', ticker: MNQ },
    ])
    expect(shown[initialSelection('mnq', shown)!]).toEqual({ type: 'ticker', ticker: MNQ })
  })

  test('selects the future of the root typed in Futures, not the first one listed', () => {
    const ESG: Ticker = { symbol: 'ESG1!', name: 'ES ESG', kind: 'future', exchange: 'CME' }
    const shown = rows('es', [], found(ESG, ES_FUTURE), 'futures')
    expect(shown[initialSelection('es', shown, 'futures')!]).toEqual({ type: 'ticker', ticker: ES_FUTURE })
  })

  test('a root typed in Futures with the suffix is offered once', () => {
    expect(rows('mnq1!', [], IDLE, 'futures')).toEqual([{ type: 'typed', symbol: 'MNQ1!' }])
  })

  test('a future typed with its suffix is offered in every tab', () => {
    for (const tab of ['all', 'stocks', 'futures', 'indices'] as const) {
      expect(rows('mnq1!', [], IDLE, tab)).toEqual([{ type: 'typed', symbol: 'MNQ1!' }])
    }
  })

  test('a symbol typed with no match is still a stock in All and Stocks, and not offered in Indices', () => {
    expect(rows('mnq', [], IDLE, 'all')).toEqual([{ type: 'typed', symbol: 'MNQ' }])
    expect(rows('mnq', [], IDLE, 'stocks')).toEqual([{ type: 'typed', symbol: 'MNQ' }])
    expect(rows('mnq', [], IDLE, 'indices')).toEqual([{ type: 'notice', text: 'No matches' }])
  })

  test('a recent future is remembered with its kind, and a recent stock of its root is another ticker', () => {
    expect(remember([ES_STOCK], ES_FUTURE)).toEqual([ES_FUTURE, ES_STOCK])
    expect(remember([ES_FUTURE, ES_STOCK], ES_STOCK)).toEqual([ES_STOCK, ES_FUTURE])
  })
})
