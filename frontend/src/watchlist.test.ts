import { afterEach, describe, expect, test, vi } from 'vitest'
import { ApiError } from './api.ts'
import {
  clampSidebarWidth,
  DEFAULT_SIDEBAR,
  enqueue,
  addOutcome,
  loadSidebar,
  MAX_WATCHLIST,
  moveSelection,
  selectionAfterRemoval,
  MIN_SIDEBAR_WIDTH,
  moveSymbol,
  dropPosition,
  saveSidebar,
  settle,
  sidebarOf,
  WatchlistQueue,
  withPending,
  withoutRefusedAdds,
  type WatchlistChange,
} from './watchlist.ts'
import { stubStorage } from './prefsTestStorage.ts'

const add = (symbol: string): WatchlistChange => ({ type: 'add', symbol })
const remove = (symbol: string): WatchlistChange => ({ type: 'remove', symbol })
const move = (symbol: string, position: number): WatchlistChange => ({ type: 'move', symbol, position })

describe('clampSidebarWidth', () => {
  test('whole pixels, at least 260 and at most 40 % of the window', () => {
    expect(clampSidebarWidth(300.4, 1000)).toBe(300)
    expect(clampSidebarWidth(100, 1000)).toBe(MIN_SIDEBAR_WIDTH)
    expect(clampSidebarWidth(900, 1000)).toBe(400)
    expect(clampSidebarWidth(500, 1001)).toBe(400)
  })

  test('a window too narrow for the least still gets the least', () => {
    expect(clampSidebarWidth(300, 300)).toBe(MIN_SIDEBAR_WIDTH)
  })
})

describe('sidebarOf', () => {
  test('is closed at the default width with nothing valid', () => {
    expect(sidebarOf(null)).toEqual(DEFAULT_SIDEBAR)
    expect(sidebarOf('x')).toEqual(DEFAULT_SIDEBAR)
    expect(sidebarOf({ open: 'yes', width: -3 })).toEqual(DEFAULT_SIDEBAR)
    expect(sidebarOf({ width: Number.NaN })).toEqual(DEFAULT_SIDEBAR)
  })

  test('reads each field apart', () => {
    expect(sidebarOf({ open: true, width: 'wide' })).toEqual({ open: true, width: DEFAULT_SIDEBAR.width })
    expect(sidebarOf({ open: 1, width: 321 })).toEqual({ open: false, width: 321 })
  })
})


describe('keeping the sidebar', () => {
  afterEach(() => vi.unstubAllGlobals())

  test('reads back what was kept, even a width that no longer fits', () => {
    stubStorage({})
    saveSidebar({ open: true, width: 5000 })
    expect(loadSidebar()).toEqual({ open: true, width: 5000 })
  })

  test('unreadable storage is as at first', () => {
    stubStorage({ 'trade-gamma.watchlist': '{not json' })
    expect(loadSidebar()).toEqual(DEFAULT_SIDEBAR)
  })
})

describe('the changes waiting', () => {
  test('of each symbol only the last change waits', () => {
    const pending = [add('SPY'), add('QQQ')]
    expect(enqueue(pending, remove('SPY'))).toEqual([add('QQQ'), remove('SPY')])
  })

  test('a change sent is settled by identity, a later one of the symbol still waits', () => {
    const sent = add('SPY')
    const later = remove('SPY')
    expect(settle([sent], sent)).toEqual([])
    expect(settle([later], sent)).toEqual([later])
  })

  test('laid over the saved list: added at the end once, removed gone', () => {
    expect(withPending(['SPY', 'QQQ'], [add('AAPL'), add('SPY'), remove('QQQ')])).toEqual(['SPY', 'AAPL'])
  })
})

describe('moving a row', () => {
  test('moveSymbol puts the symbol at the position, the rest keep their order', () => {
    expect(moveSymbol(['A', 'B', 'C', 'D'], 'D', 1)).toEqual(['A', 'D', 'B', 'C'])
    expect(moveSymbol(['A', 'B', 'C', 'D'], 'A', 3)).toEqual(['B', 'C', 'D', 'A'])
    expect(moveSymbol(['A', 'B'], 'A', 9)).toEqual(['B', 'A'])
    expect(moveSymbol(['A', 'B'], 'B', -3)).toEqual(['B', 'A'])
  })

  test('a symbol not in the list leaves it as it is', () => {
    expect(moveSymbol(['A', 'B'], 'Z', 0)).toEqual(['A', 'B'])
  })

  test('laid over the saved list, a move is applied in its turn', () => {
    expect(withPending(['A', 'B', 'C'], [move('C', 0), remove('B')])).toEqual(['C', 'A'])
  })

  test('a move of a symbol not yet saved adds it there', () => {
    expect(withPending(['A', 'B'], [move('Z', 1)])).toEqual(['A', 'Z', 'B'])
  })

  test('dropPosition: the index among the others a row dropped at a gap takes', () => {
    // gap k is before row k (0..n)
    expect(dropPosition(0, 3)).toBe(2)
    expect(dropPosition(2, 0)).toBe(0)
    expect(dropPosition(1, 1)).toBe(1)
    expect(dropPosition(1, 2)).toBe(1)
    expect(dropPosition(1, 4)).toBe(3)
  })
})

describe('WatchlistQueue', () => {
  test('sends a change and says nothing is unsaved', async () => {
    const sent: WatchlistChange[] = []
    const queue = new WatchlistQueue(
      async (change) => void sent.push(change),
      async () => [],
    )

    const result = await queue.add(add('SPY'))

    expect(sent).toEqual([add('SPY')])
    expect(result).toEqual({ unsaved: false, refused: [], refusedAdds: [] })
    expect(queue.waiting).toEqual([])
  })

  test('a backend that fails leaves the change waiting until flushed again', async () => {
    let down = true
    const queue = new WatchlistQueue(
      async () => {
        if (down) throw new ApiError(502, 'Bad Gateway')
      },
      async () => [],
    )

    expect(await queue.add(add('SPY'))).toEqual({ unsaved: true, refused: [], refusedAdds: [] })
    expect(queue.waiting).toEqual([add('SPY')])

    down = false
    expect(await queue.flush()).toEqual({ unsaved: false, refused: [], refusedAdds: [] })
    expect(queue.waiting).toEqual([])
  })

  test('a change refused for good is dropped', async () => {
    const queue = new WatchlistQueue(
      async () => {
        throw new ApiError(404, 'unknown')
      },
      async () => [],
    )

    expect(await queue.add(add('ZZZ'))).toEqual({ unsaved: false, refused: ['ZZZ'], refusedAdds: ['ZZZ'] })
    expect(queue.waiting).toEqual([])
  })

  test('a refused add is off the screen at once, with no reload', async () => {
    const queue = new WatchlistQueue(
      async () => {
        throw new ApiError(404, 'unknown')
      },
      async () => ['SPY'],
    )
    const onScreen = withPending(['SPY'], [add('ZZZ')])
    expect(onScreen).toEqual(['SPY', 'ZZZ'])

    const result = await queue.add(add('ZZZ'))

    expect(withoutRefusedAdds(onScreen, result!)).toEqual(['SPY'])
  })

  test('load lays what waits over what the backend has', async () => {
    const queue = new WatchlistQueue(
      async () => {
        throw new ApiError(502, 'Bad Gateway')
      },
      async () => ['SPY'],
    )
    await queue.add(add('QQQ'))

    expect(await queue.load()).toEqual(['SPY', 'QQQ'])
  })
})

describe('addOutcome: a future', () => {
  test('is added as typed, and is not the stock of its root', () => {
    expect(addOutcome(['ES'], 'es1!')).toBe('add')
    expect(addOutcome(['ES1!'], ' es1! ')).toBe('duplicate')
  })
})

describe('addOutcome', () => {
  test('a new symbol is added, a repeated one (any case) ignored', () => {
    expect(addOutcome(['SPY'], 'QQQ')).toBe('add')
    expect(addOutcome(['SPY'], 'spy')).toBe('duplicate')
  })

  test('the 31st symbol is refused, a repeated one at the limit is just a duplicate', () => {
    const full = Array.from({ length: MAX_WATCHLIST }, (_, n) => 'T' + n)
    expect(MAX_WATCHLIST).toBe(30)
    expect(addOutcome(full, 'NEW')).toBe('full')
    expect(addOutcome(full, 'T4')).toBe('duplicate')
  })
})

describe('withPending at the limit', () => {
  test('an add past 30 symbols is not shown', () => {
    const full = Array.from({ length: MAX_WATCHLIST }, (_, n) => 'T' + n)
    expect(withPending(full, [add('NEW')])).toEqual(full)
  })
})

describe('moveSelection', () => {
  const list = ['SPY', 'QQQ', 'AAPL']

  test('moves one down or up, stopping at the ends', () => {
    expect(moveSelection(list, 'SPY', 1)).toBe('QQQ')
    expect(moveSelection(list, 'AAPL', -1)).toBe('QQQ')
    expect(moveSelection(list, 'AAPL', 1)).toBe('AAPL')
    expect(moveSelection(list, 'SPY', -1)).toBe('SPY')
  })

  test('with none selected, down picks the first and up the last', () => {
    expect(moveSelection(list, null, 1)).toBe('SPY')
    expect(moveSelection(list, null, -1)).toBe('AAPL')
    expect(moveSelection([], null, 1)).toBeNull()
  })
})

describe('selectionAfterRemoval', () => {
  const list = ['SPY', 'QQQ', 'AAPL']

  test('the next row, else the one before, else none', () => {
    expect(selectionAfterRemoval(list, 'QQQ')).toBe('AAPL')
    expect(selectionAfterRemoval(list, 'AAPL')).toBe('QQQ')
    expect(selectionAfterRemoval(['SPY'], 'SPY')).toBeNull()
  })
})

describe('WatchlistQueue refusals', () => {
  test('keeps the reason of the last refusal', async () => {
    const queue = new WatchlistQueue(
      async () => {
        throw new ApiError(404, 'ZZZ is not a stock or ETF IB recognises')
      },
      async () => [],
    )
    expect(queue.lastRefusal).toBeNull()
    await queue.add(add('ZZZ'))
    expect(queue.lastRefusal).toBe('ZZZ is not a stock or ETF IB recognises')
  })
})
