// The backend's ticker for a TradingView symbol

// The exchanges TradingView lists futures on: their options aren't profiled (spec 59 leaves futures out)
const FUTURES_EXCHANGES = new Set([
  'CME',
  'CME_MINI',
  'CBOT',
  'CBOT_MINI',
  'NYMEX',
  'NYMEX_MINI',
  'COMEX',
  'COMEX_MINI',
  'ICEUS',
  'ICEEUR',
  'EUREX',
])

export type TickerOf =
  | { ticker: string }
  // A future, or a symbol that isn't a single ticker (a spread like SPY/QQQ, an empty chart)
  | { none: 'future' | 'not-a-ticker' }

/**
 * TradingView's symbol ("BATS:SPY", "CBOE:SPX", "NYSE:BRK.B") as the backend names
 * the ticker ("SPY", "SPX", "BRK B"): without the exchange, and with a share class
 * after a space as IB writes it.
 */
export function tickerOf(symbol: string): TickerOf {
  // One symbol, its exchange optional; anything else (SPY/QQQ, SPY*2) is an expression of several
  const parts = /^(?:([A-Z0-9_]+):)?([A-Z0-9.!]+)$/.exec(symbol.trim().toUpperCase())
  if (!parts) return { none: 'not-a-ticker' }
  const [, exchange = '', name] = parts
  if (name.endsWith('!') || FUTURES_EXCHANGES.has(exchange)) return { none: 'future' }
  if (!/^[A-Z0-9]+(\.[A-Z0-9]+)?$/.test(name)) return { none: 'not-a-ticker' }
  return { ticker: name.replace('.', ' ') }
}
