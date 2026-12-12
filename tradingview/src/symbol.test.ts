import { describe, expect, it } from 'vitest'
import { tickerOf } from './symbol'

describe('tickerOf', () => {
  it('drops the exchange', () => {
    expect(tickerOf('BATS:SPY')).toEqual({ ticker: 'SPY' })
    expect(tickerOf('NASDAQ:QQQ')).toEqual({ ticker: 'QQQ' })
    expect(tickerOf('AAPL')).toEqual({ ticker: 'AAPL' })
  })

  it('takes the indices from any of their exchanges', () => {
    expect(tickerOf('CBOE:SPX')).toEqual({ ticker: 'SPX' })
    expect(tickerOf('TVC:SPX')).toEqual({ ticker: 'SPX' })
    expect(tickerOf('SP:SPX')).toEqual({ ticker: 'SPX' })
    expect(tickerOf('NASDAQ:NDX')).toEqual({ ticker: 'NDX' })
    expect(tickerOf('TVC:RUT')).toEqual({ ticker: 'RUT' })
  })

  it('writes a share class as IB does', () => {
    expect(tickerOf('NYSE:BRK.B')).toEqual({ ticker: 'BRK B' })
  })

  it('leaves futures out', () => {
    expect(tickerOf('CME_MINI:ES1!')).toEqual({ none: 'future' })
    expect(tickerOf('CME_MINI:ESZ2026')).toEqual({ none: 'future' })
    expect(tickerOf('NQ1!')).toEqual({ none: 'future' })
  })

  it('takes no ticker from a spread or an empty chart', () => {
    expect(tickerOf('BATS:SPY/NASDAQ:QQQ')).toEqual({ none: 'not-a-ticker' })
    expect(tickerOf('')).toEqual({ none: 'not-a-ticker' })
  })
})
