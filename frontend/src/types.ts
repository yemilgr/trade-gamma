// What the backend sends over REST and /ws (docs/SPEC.md §7.8)

export type IbStatus = 'connected' | 'disconnected'

export type Interval = '1m' | '5m' | '15m'

// A candle, timed by its start in Unix seconds
export type Candle = { time: number; open: number; high: number; low: number; close: number }

export type StatusMessage = { type: 'status'; ib: IbStatus }

export type SpotMessage = { type: 'spot'; symbol: string; price: number; ts: string }

// The candle in progress, each time it changes
export type CandleMessage = { type: 'candle'; symbol: string; interval: Interval; bar: Candle }

export type LiveMessage = SpotMessage | CandleMessage

export type ServerMessage = StatusMessage | LiveMessage
