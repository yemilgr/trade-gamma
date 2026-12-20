import { describe, expect, test } from 'vitest'
import { readRecents } from './recents.ts'

const MNQ = { symbol: 'MNQ1!', name: 'Micro E-Mini Nasdaq-100 Index', kind: 'future', exchange: 'CME' }
const SPY = { symbol: 'SPY', name: null, kind: 'stock', exchange: null }

describe('readRecents', () => {
  test('keeps a future with its kind, with the stocks and indices kept before', () => {
    const SPX = { symbol: 'SPX', name: 'S&P 500', kind: 'index', exchange: 'CBOE' }
    expect(readRecents([MNQ, SPY, SPX])).toEqual([MNQ, SPY, SPX])
  })

  test('leaves out one with no kind or a kind it does not know, as before', () => {
    expect(readRecents([{ symbol: 'QQQ', name: null, exchange: null }, { ...SPY, kind: 'bond' }, SPY])).toEqual([SPY])
  })

  test('is none for what is not a list', () => {
    expect(readRecents(undefined)).toEqual([])
    expect(readRecents('SPY')).toEqual([])
  })
})
