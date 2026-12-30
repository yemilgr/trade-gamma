import type { LogsMessage } from './logs.ts'
import type { LoadedMessage } from './loaded.ts'
import type { FillMarkMessage } from './fillMarks.ts'
import type { TradingJournalMessage } from './tradeJournal.ts'
import type { EntryCancelledMessage, OrderDelayedMessage, OrderRejectedMessage } from './orderNotices.ts'
// What the backend sends over REST and /ws (docs/SPEC.md §7.8)

import type { Interval } from './interval.ts'
import type { Quote } from './quotes.ts'

export type IbStatus = 'connected' | 'disconnected'

// Whether it's SPY's regular trading hours
export type Market = 'open' | 'closed'

// A candle, timed by its start in Unix seconds; volume null where IB has
// none (an index)
export type Candle = {
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number | null
  // Of the 4:00-9:30 ET hours (spec 30); the regular candles don't carry it
  premarket?: boolean
  // Outside a future's regular hours (9:30-16:00 ET): the stretches of a session before the open and
  // after the close (spec 71). Every layer treats it as a premarket candle (isPremarket), but the
  // premarket setting doesn't apply: it is always served
  overnight?: boolean
  // The date of the session it's of (2026-10-20), where the backend sends one:
  // a future's Globex session runs from 18:00 ET and is dated by the day it
  // ends (spec 71). Without it, its start's date in ET. Read it through
  // candleSession (time.ts)
  session?: string
}

export type StatusMessage = { type: 'status'; ib: IbStatus; market: Market }

// The brokerage account (spec 21): its balances and P&L of the day, a null
// where IB sent none. stale: IB is down and this is what was last heard.
// available false: IB has no account to read
// What names an instrument in a holding or an order. underlying is the ticker
// a click loads, null for what isn't one (a future)
export type Instrument = {
  symbol: string
  sec_type: string
  underlying: string | null
  // An option's: its expiry as IB writes it (20261106), strike and right (C | P)
  expiry: string | null
  strike: number | null
  right: string | null
  // A future's (spec 72): its month (202612), what a point is worth and its tick, null until IB has said
  contract_month?: string | null
  multiplier?: number | null
  tick?: number | null
  // Whether it is the month its continuous future follows, the one its chart draws; null until known
  followed?: boolean | null
  // The last trading day (2026-12-18) of a month the roll left behind, else null
  old_month_expires?: string | null
}

// A holding of the account
export type PositionRow = Instrument & {
  id: number
  // Negative for a short
  qty: number
  // The price paid per share (or per option's unit, its multiplier left out)
  avg_price: number
  cost: number
  market_value: number | null
  unrealized: number | null
  unrealized_pct: number | null
  realized: number | null
  realized_pct: number | null
}

// What a pending Bracket starts from (specs 45 and 55): the holding's average and
// last price and tick, and the stop and take profit it has already
export type BracketPreview = {
  eligible: boolean
  reason: string | null
  // Whether a stop alone can go on it: also beside an Underlying stop, which it replaces (spec 69)
  stop_eligible?: boolean
  quantity: number
  average: number
  last: number
  tick: number
  option: boolean
  stop: number | null
  take_profit: number | null
  trailing: boolean
}

// What BE Stop or BE Trail would do to a holding now, from the backend (spec
// 35); it sends nothing. reason: why not, when eligible is false
export type BreakEvenPreview = {
  eligible: boolean
  reason: string | null
  break_even: number
  quantity: number
  last: number
  // BE Stop only: move the stop legs, or create one. uncovered (BE Trail too)
  // is how much of the holding is left without the stop. replace: outside
  // regular hours, a stop that only works in them gives way to one that works
  action?: 'move' | 'replace' | 'create'
  uncovered?: number
  // The underlying's prices of the Underlying stops the new stop replaces (spec 69)
  replaces_underlying?: number[]
  // And of the targets that go with them (spec 75)
  drops_targets?: number[]
  // BE Trail only: how far behind the last price the stop starts, and whether
  // a take profit stays
  distance?: number | null
  take_profit_kept?: boolean
  // BE Trail only: whether the app trails it (a Managed Trail), else IB does
  managed?: boolean
  // The orders cancelled and sent again in the stop's OCA group (spec 38):
  // ['take profit'], none for a move
  resends?: string[]
  // What to know of the order outside regular hours (spec 66), null inside them
  note?: string | null
}

// What a protective order would do to a holding now, from the backend (spec
// 37); it sends nothing. price: as snapped to the tick. action: move the
// orders of that kind it has, replace the other kinds of stop, or create one.
// reason: why not, when eligible is false
export type ProtectPreview = {
  eligible: boolean
  reason: string | null
  price: number
  quantity: number
  last: number
  action: 'move' | 'add' | 'replace' | 'create'
  distance: number | null
  replaces: 'stop' | 'trail' | null
  // The underlying's prices of the Underlying stops it replaces (spec 69), and
  // of the targets that go with them (spec 75)
  replaces_underlying?: number[]
  drops_targets?: number[]
  // How many a new order is for: what the order beside it covers (ADR 0020)
  size?: number
  // An Underlying stop's only (spec 73): the orders it takes the place of, a take
  // profit too, and how much of the holding is left without it when it's moved
  cancels?: string[]
  uncovered?: number
  // The orders cancelled and sent again in the new order's OCA group (spec
  // 38): ['take profit'], ['stop', 'trailing stop'], none for a move
  resends?: string[]
  // What to know of the order outside regular hours (spec 66), null inside them
  note?: string | null
}

// What a protective order did: the same fields as the preview that matter
// after, the ids of the orders it left and the notice to show
export type ProtectResult = {
  action: 'move' | 'add' | 'replace' | 'create'
  kind: 'stop' | 'take_profit' | 'trail' | 'underlying_stop' | 'underlying_target'
  price: number
  quantity: number
  order_ids: number[]
  uncovered: number
  distance: number | null
  notice: string
}

// An order alive on the account, from any application. limit and stop: the
// prices its type has, null otherwise (a trailing stop's stop is the one IB
// works out, null until it has; trail_amount or trail_percent is how far it
// trails)
export type OrderRow = Instrument & {
  // IB's contract id of the instrument the order is on
  con_id: number
  // IB's permanent id: grows with time
  id: number
  // The id its client gave it (0 for an order placed in TWS)
  order_id: number
  // The order a Bracket's leg hangs from; null for any other order
  parent_id: number | null
  // The OCA group it is in (a stop and take profit put on a holding share one); null for none
  oca_group?: string | null
  side: string
  qty: number
  type: string
  limit: number | null
  stop: number | null
  trail_amount: number | null
  trail_percent: number | null
  tif: string
  status: string
  // What of qty is still to fill (a partly filled order's remaining)
  remaining?: number
  // Whether this connection can change its price (spec 32)
  modifiable: boolean
  // Whether this connection can change its quantity (ADR 0019)
  resizable: boolean
  // An option's stop at a price of its underlying (spec 69): sold with it at or under it, or over it
  // with `above`; null for any other order
  underlying_stop?: UnderlyingStop | null
  // The drawing whose price a waiting entry waits for (spec 75); null for any other order
  drawing_id?: string | null
  // The price of the underlying a waiting option buys at, over it with `above`; null for any other order
  waits_for?: { price: number; above: boolean } | null
}

// target: the price of the underlying it takes its profit at, on the other side (spec 75)
// `price` is null with only a target (spec 76), `above` still being its stop's side
export type UnderlyingStop = { price: number | null; above: boolean; target?: number }

// Today's trades in one instrument, from IB's executions: avg_buy and
// avg_sell are per share, null with none on that side; realized is the P&L IB
// reported, null until it has
export type TradeSummaryRow = Instrument & {
  id: number
  buys: number
  sells: number
  net: number
  avg_buy: number | null
  avg_sell: number | null
  realized: number | null
}

export type AccountMessage =
  | {
      type: 'account'
      available: true
      stale: boolean
      account: string
      mode: 'paper' | 'live'
      // How many accounts IB manages: the first is the one shown
      accounts: number
      currency: string
      net_liquidation: number | null
      cash: number | null
      buying_power: number | null
      daily_pnl: number | null
      // Of the equity the day started with
      daily_pnl_pct: number | null
      positions: PositionRow[]
      orders: OrderRow[]
      trades: TradeSummaryRow[]
    }
  | { type: 'account'; available: false; stale: false; account: null }

export type SpotMessage = { type: 'spot'; symbol: string; price: number; ts: string }

// An option contract's last price (spec 31): there is no candle stream for it
// An option's model greeks; null for what IB hasn't sent
export type ContractGreeks = {
  delta: number | null
  gamma: number | null
  theta: number | null
  vega: number | null
  iv: number | null
}

export type ContractSpotMessage = {
  type: 'contract_spot'
  con_id: number
  price: number
  greeks: ContractGreeks | null
  ts: string
}

// The candle in progress, each time it changes
export type CandleMessage = { type: 'candle'; symbol: string; interval: Interval; bar: Candle }

// N in the GEX formula: the day's volume, or the open interest
export type Metric = 'VOL' | 'OI'

// Both, VOL first: the order of the menu's buttons, of the composite bars'
// segments from the edge out and of the tooltip's columns
export const METRICS: Metric[] = ['VOL', 'OI']

// IB's live data, or the last values at the close ("cierre" in the UI)
export type DataMode = 'live' | 'frozen'

// A strike's net GEX, and its call and put parts, in $ per 1% move of the underlying
export type ProfileBar = { strike: number; net: number; call: number; put: number }

// What IB sent of a strike's call and put: the day's volume, the open
// interest and the implied volatility (null if IB worked out none)
export type ProfileStrike = {
  strike: number
  call_volume: number
  put_volume: number
  call_oi: number
  put_oi: number
  call_iv: number | null
  put_iv: number | null
}

// An expiration's strikes of largest positive and negative net GEX, if any
export type Majors = { dte: number; positive: number | null; negative: number | null }

// What a metric draws: the bars and the zero gamma are the 1st expiration's,
// and the majors each expiration's, in order
export type MetricProfile = {
  bars: ProfileBar[]
  majors: Majors[]
  zero_gamma: number | null
  net_gex: NetGex
}

// The signed sum of every strike's net GEX (dollars per 1 % move): each
// expiration's, and both added up
export type NetGex = { total: number; by_expiration: { dte: number; net: number }[] }

// A ticker's GEX profile for both metrics
export type Profile = {
  symbol: string
  // The recorded snapshot it's of; null while it isn't recorded
  snapshot_id: number | null
  ts: string
  session_date: string
  data_mode: DataMode
  spot: number
  // Contracts with neither IB's gamma nor an IV to work one out
  discarded: number
  // expected_move: in dollars, at 1σ; null with no IV at the money
  expirations: { date: string; dte: number; expected_move: number | null }[]
  // The 1st expiration's, like the bars
  strikes: ProfileStrike[]
  metrics: Record<Metric, MetricProfile>
}

// A recorded profile to choose from: "último", or a quarter hour like "10:15"
export type ProfileChoice = { id: number; label: string; ts: string }

// A ticker IB's search finds that can be profiled: a stock or ETF with
// options, an index, or a continuous future (MNQ1!), with its name and
// primary exchange
export type SearchMatch = {
  symbol: string
  name: string
  kind: 'stock' | 'index' | 'future'
  exchange: string
}

// A subscribed ticker's profile, each cycle during regular hours
export type ProfileMessage = { type: 'profile'; profile: Profile }

// Which way a group of trades pushed the price: bought at the ask or above,
// sold at the bid or below, or between them. Off exchange has none (null)
export type Side = 'buy' | 'sell' | 'mid'

// The trades of one second, side and venue (exchange, or off it: reported to
// a TRF), time in Unix seconds, price their volume-weighted mean, volume in
// shares
export type Group = {
  time: number
  side: Side | null
  venue: 'exchange' | 'off'
  price: number
  volume: number
  prints: number
}

// The groups of a subscribed ticker that just closed
export type TradesMessage = { type: 'trades'; symbol: string; groups: Group[] }

// A sample of the book of a subscribed ticker: its time in Unix seconds and
// its levels as [price, size], best first
export type BookSample = {
  time: number
  bids: [number, number][]
  asks: [number, number][]
}

export type BookMessage = { type: 'book'; symbol: string; sample: BookSample }

// What a subscribed ticker's trades (and book) are doing: taken ("ok"), not
// taken ("off": the market is closed, or an index), refused for lack of a
// subscription, or for IB's limit
export type LiquidityState = 'ok' | 'off' | 'no-subscription' | 'limit'
export type LiquidityMessage = {
  type: 'liquidity'
  symbol: string
  book: LiquidityState
  trades: LiquidityState
}

// The watchlist's live quotes, in the list's order (spec 23)
export type WatchlistMessage = { type: 'watchlist'; quotes: Quote[]; stale: boolean }

// The live quote of what the Open dialog is about to buy or sell
export type EntryQuoteMessage = {
  type: 'entry_quote'
  symbol: string
  con_id: number | null
  bid: number | null
  ask: number | null
  last: number | null
  mid: number | null
  subscribed: boolean
  stale: boolean
}

// The live spot and contracts of the chain the Open dialog lists (manual selection)
export type ChainQuotesMessage = {
  type: 'chain_quotes'
  symbol: string
  spot: number | null
  quotes: {
    con_id: number
    bid: number | null
    ask: number | null
    spread: number | null
    delta: number | null
    volume: number | null
  }[]
  stale: boolean
}

export type LiveMessage =
  | SpotMessage
  | CandleMessage
  | ProfileMessage
  | TradesMessage
  | BookMessage
  | LiquidityMessage

// A market's internals at the end of a minute, or so far in the one in
// progress (spec 65): null where there's none. Since the open but for tick
export type MarketMinute = {
  tick: number | null
  trin: number | null
  // Stocks advancing and declining, and the volume of each
  adv: number | null
  dec: number | null
  up_vol: number | null
  down_vol: number | null
}

/** Both markets' internals of the minute that starts at time, in Unix seconds. */
export type InternalMinute = { time: number; NYSE: MarketMinute; NASDAQ: MarketMinute }

// Why internals are missing: no market data subscription for them, another session of the user's taking the
// market data (the mobile app, another TWS), no IB, IB sending nothing of them with no error while the TICK
// comes, or a history that failed or lacks minutes the feed missed,
// which IB is asked for again
export type InternalsNotice = 'subscription' | 'other_session' | 'disconnected' | 'history' | 'silent'

// GET /api/internals: a regular session's, open and close its bounds (a half day closes at 13:00)
export type Internals = {
  session: string
  open: number
  close: number
  minutes: InternalMinute[]
  // The first minute with its ADD and VOLD recorded
  recorded_from: number | null
  notice: InternalsNotice | null
}

// The minute in progress, at most once a second, and once more as it ends (closed)
export type InternalsMessage = {
  type: 'internals'
  minute: InternalMinute
  closed: boolean
  recorded_from: number | null
  notice: InternalsNotice | null
}

// The backend applied a change of settings that shows (spec 24): load again
export type SettingsMessage = { type: 'settings' }

// Another page changed a key of the kept state (ADR 0013); value null: forgotten
// `frontend` is the version of the frontend's code (frontendVersion.ts)
export type KeptStateMessage = { type: 'kept_state'; key: string; value: unknown; frontend?: string }

export type TrailMode = '$' | '%' | 'atr' | 'candles'

// A Managed Trail of the connected account (spec 74): how it trails, where its
// stop is and was (`path`: instant in seconds, price). `lost`: no price to
// follow, drawn as paused
export type TrailRow = {
  con_id: number
  symbol: string
  source: 'share' | 'premium' | 'underlying'
  below: boolean
  mode: TrailMode
  value: number
  interval: Interval
  move: 'live' | 'close'
  start_price: number | null
  state: 'waiting' | 'trailing' | 'paused'
  pause_reason: 'user' | 'moved' | 'rejected' | null
  lost: boolean
  stop: number
  // Null where there is none: a candles trail's, or an ATR not known yet
  distance: number | null
  quantity: number
  path: [number, number][]
  // Where the user last put the stop, the trail's own moves apart
  user_stop: number | null
}

export type TrailsMessage = { type: 'trails'; trails: TrailRow[] }

// What matters in a trail; `text` is said as it comes
export type TrailNoticeMessage = {
  type: 'trail_notice'
  con_id: number
  symbol: string
  event: 'started' | 'paused' | 'lost' | 'resumed'
  text: string
}

// The Trading Brake's rules in force today, by the settings that hold them (spec 80); null is off
export type BrakeRules = {
  brake_losing_streak: number | null
  brake_pause_minutes: number
  brake_max_opens: number | null
}

// How the day goes against them. `mode` is null with no account connected
export type BrakeMessage = {
  type: 'brake'
  mode: 'paper' | 'live' | null
  rules: BrakeRules
  losses: number
  opens: number
  waiting: number
  // Unix seconds; null with no pause under way
  paused_until: number | null
}

export type BrakeNoticeMessage = { type: 'brake_notice'; event: 'paused' | 'max_opens'; text: string }

// As a stop's preview, with the value and distance the trail would trail by
export type TrailPreview = ProtectPreview & { value?: number | null; start_price?: number | null }

export type ServerMessage =
  | BrakeMessage
  | BrakeNoticeMessage
  | TrailsMessage
  | TrailNoticeMessage
  | TradingJournalMessage
  | LoadedMessage
  | OrderRejectedMessage
  | OrderDelayedMessage
  | EntryCancelledMessage
  | FillMarkMessage
  | StatusMessage
  | SettingsMessage
  | KeptStateMessage
  | AccountMessage
  | WatchlistMessage
  | LogsMessage
  | InternalsMessage
  | EntryQuoteMessage
  | ChainQuotesMessage
  | ContractSpotMessage
  | LiveMessage
