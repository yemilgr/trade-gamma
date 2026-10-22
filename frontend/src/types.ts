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

// N in the GEX formula: the day's volume, or the open interest
export type Metric = 'VOL' | 'OI'

// IB's live data, or the last values at the close ("cierre" in the UI)
export type DataMode = 'live' | 'frozen'

// A strike's net GEX, and its call and put parts, in $ per 1% move of the underlying
export type ProfileBar = { strike: number; net: number; call: number; put: number }

// A ticker's GEX profile for both metrics; the bars are its 1st expiration's
export type Profile = {
  symbol: string
  ts: string
  session_date: string
  data_mode: DataMode
  spot: number
  expirations: { date: string; dte: number }[]
  metrics: Record<Metric, { bars: ProfileBar[] }>
}

export type ServerMessage = StatusMessage | LiveMessage
