// The settings' model (spec 24, ADR 0013): the fields the backend lets the page override, their ranges, and the
// overrides kept in the kept state. Pure but for keeping them.

import { premarketHint } from './premarket.ts'
import { prefs } from './prefs.ts'
import type { SettingsMessage } from './types.ts'

export type SettingKey =
  | 'ib_host'
  | 'ib_client_id'
  | 'gex_watchlist'
  | 'gex_cycle_seconds'
  | 'gex_batch_size'
  | 'gex_batch_timeout'
  | 'gex_em_multiple'
  | 'gex_strike_window_pct'
  | 'liq_watchlist'
  | 'liq_depth_rows'
  | 'liq_sample_seconds'
  | 'candle_history_sessions'
  | 'premarket_candles'
  | 'log_level'
  | 'order_budget_percent'
  | 'daily_loss_percent'
  | 'brake_losing_streak'
  | 'brake_pause_minutes'
  | 'brake_max_opens'
  | 'order_type'
  | 'order_sl_percent'
  | 'order_tp_percent'
  | 'order_risk_percent'
  | 'order_tp_r'
  | 'order_outside_rth_offset_percent'
  | 'order_ticket'
  | 'fut_budget_percent'
  | 'fut_risk_percent'
  | 'fut_order_ticket'
  | 'opt_order_ticket'
  | 'fut_order_type'
  | 'fut_sl_percent'
  | 'fut_tp_percent'
  | 'fut_tp_r'
  | 'opt_budget_percent'
  | 'opt_risk_percent'
  | 'opt_order_type'
  | 'opt_sl_percent'
  | 'opt_tp_percent'
  | 'opt_selection'
  | 'opt_min_volume'
  | 'opt_min_delta'
  | 'opt_target_delta'
  | 'opt_num_strikes'
  | 'opt_allow_0dte'
  | 'opt_max_iv_rank'
  | 'opt_max_iv_hv_ratio'
  | 'companion_min_interval_minutes'
  | 'companion_review_minutes'
  | 'companion_daily_calls'
  | 'companion_max_usage_percent'

export const LOG_LEVELS = ['DEBUG', 'INFO', 'WARNING', 'ERROR'] as const
export type LogLevel = (typeof LOG_LEVELS)[number]

/** A value of a setting: text, a number, a list of tickers, a log level, or `null` for one switched off. */
export type SettingValue = string | number | boolean | string[] | null

/** The overrides: a field absent has none; a watchlist of `[]` is an override of none. */
export type Overrides = Partial<Record<SettingKey, SettingValue>>

/** What the environment gave, or what is in effect: every field. */
export type Values = Partial<Record<SettingKey, SettingValue>>

export type SettingKind = 'text' | 'integer' | 'number' | 'list' | 'choice' | 'boolean'

export const ORDER_TYPES = ['MKT', 'LMT'] as const
export const OPT_SELECTIONS = ['auto', 'manual'] as const
export const ORDER_TICKETS = ['dialog', 'chart'] as const
export const BOOLEANS = ['true', 'false'] as const

export interface Setting {
  key: SettingKey
  /** The environment variable it overrides; none for the recorded tickers, set in Settings only. */
  env?: string
  section: string
  /** The tab of its section it's in, for a section with tabs (Trading). */
  tab?: string
  label: string
  kind: SettingKind
  /** Inclusive range of a number (and the integers). */
  min?: number
  max?: number
  /** `min` itself isn't valid. */
  exclusiveMin?: boolean
  /** The choices of a `choice`. */
  options?: readonly string[]
  /** What the choices are called on screen, where their values aren't it. */
  optionLabels?: Readonly<Record<string, string>>
  /** When a change takes effect. */
  effect: string
  /** A note under the field's label (its tooltip), where the label isn't enough. */
  hint?: string
  /** The value of another setting under which this one doesn't count, and what its note says then. */
  unusedWith?: { key: SettingKey; value: string; why: string }
  /** `off` is a value too: an override of `null`, disabled whatever the environment sets. */
  offable?: boolean
}

export const MAX_TICKERS = 30

const APPLIES = 'Applies when saved'

export const SETTINGS: readonly Setting[] = [
  { key: 'ib_host', env: 'IB_HOST', section: 'Connection', label: 'IB host', kind: 'text', effect: 'Reconnects to IB when saved' },
  {
    key: 'ib_client_id', env: 'IB_CLIENT_ID',
    section: 'Connection',
    label: 'Client ID',
    kind: 'integer',
    min: 0,
    max: 999999,
    effect: 'Reconnects to IB when saved',
  },
  { key: 'gex_watchlist', section: 'GEX recording', label: 'Recorded tickers', kind: 'list', effect: APPLIES },
  {
    key: 'gex_cycle_seconds', env: 'GEX_CYCLE_SECONDS',
    section: 'GEX recording',
    label: 'Cycle seconds',
    kind: 'number',
    min: 10,
    max: 3600,
    effect: APPLIES,
  },
  {
    key: 'gex_batch_size', env: 'GEX_BATCH_SIZE',
    section: 'GEX recording',
    label: 'Batch size',
    kind: 'integer',
    min: 1,
    max: 100,
    effect: APPLIES,
  },
  {
    key: 'gex_batch_timeout', env: 'GEX_BATCH_TIMEOUT',
    section: 'GEX recording',
    label: 'Batch timeout',
    kind: 'number',
    min: 0.5,
    max: 30,
    effect: APPLIES,
  },
  {
    key: 'gex_em_multiple', env: 'GEX_EM_MULTIPLE',
    section: 'GEX recording',
    label: 'Expected-move multiple',
    kind: 'number',
    min: 0.5,
    max: 5,
    effect: APPLIES,
  },
  {
    key: 'gex_strike_window_pct', env: 'GEX_STRIKE_WINDOW_PCT',
    section: 'GEX recording',
    label: 'Strike window %',
    kind: 'number',
    min: 0.5,
    max: 20,
    effect: APPLIES,
  },
  { key: 'liq_watchlist', section: 'Liquidity', label: 'Recorded tickers', kind: 'list', effect: APPLIES },
  {
    key: 'liq_depth_rows', env: 'LIQ_DEPTH_ROWS',
    section: 'Liquidity',
    label: 'Depth rows',
    kind: 'integer',
    min: 1,
    max: 50,
    effect: APPLIES,
  },
  {
    key: 'liq_sample_seconds', env: 'LIQ_SAMPLE_SECONDS',
    section: 'Liquidity',
    label: 'Sample seconds',
    kind: 'number',
    min: 0.5,
    max: 60,
    effect: APPLIES,
  },
  {
    key: 'candle_history_sessions', env: 'CANDLE_HISTORY_SESSIONS',
    section: 'Candles',
    label: 'History sessions',
    kind: 'integer',
    min: 1,
    max: 60,
    effect: APPLIES,
  },
  {
    key: 'premarket_candles', env: 'PREMARKET_CANDLES',
    section: 'Candles',
    label: 'Pre-market candles',
    kind: 'boolean',
    options: BOOLEANS,
    hint: premarketHint(),
    effect: APPLIES,
  },
  {
    key: 'log_level', env: 'LOG_LEVEL',
    section: 'Logging',
    label: 'Log level',
    kind: 'choice',
    options: LOG_LEVELS,
    effect: 'Applies when saved',
  },
  {
    key: 'daily_loss_percent', env: 'DAILY_LOSS_PERCENT',
    section: 'Trading',
    tab: 'General',
    label: 'Daily Loss Limit %',
    kind: 'number',
    min: 0,
    max: 100,
    exclusiveMin: true,
    effect: 'Read at each order · Unset: nothing is opened',
  },
  {
    key: 'brake_losing_streak', env: 'BRAKE_LOSING_STREAK',
    section: 'Trading',
    tab: 'General',
    label: 'Losing streak',
    kind: 'integer',
    min: 1,
    max: 1000,
    offable: true,
    hint: 'Losses in a row, in the whole account today, that pause the Opens. In LIVE a looser value applies from tomorrow',
    effect: "Empty: the environment's value · off: no pause",
  },
  {
    key: 'brake_pause_minutes', env: 'BRAKE_PAUSE_MINUTES',
    section: 'Trading',
    tab: 'General',
    label: 'Pause (minutes)',
    kind: 'integer',
    min: 1,
    max: 1440,
    hint: 'From the close of the last loss, until midnight ET at most. It cancels the waiting entries',
    effect: 'Read at each order',
  },
  {
    key: 'brake_max_opens', env: 'BRAKE_MAX_OPENS',
    section: 'Trading',
    tab: 'General',
    label: 'Max opens per day',
    kind: 'integer',
    min: 1,
    max: 1000,
    offable: true,
    hint: 'Orders that entered something today, in the whole account; adding counts. In LIVE a looser value applies from tomorrow',
    effect: "Empty: the environment's value · off: no maximum",
  },
  {
    key: 'order_budget_percent', env: 'ORDER_BUDGET_PERCENT',
    section: 'Trading',
    tab: 'Shares',
    label: 'Budget %',
    kind: 'number',
    min: 0,
    max: 100,
    exclusiveMin: true,
    effect: 'Read at each order · Unset: no opening by budget',
  },
  {
    key: 'order_risk_percent', env: 'ORDER_RISK_PERCENT',
    section: 'Trading',
    tab: 'Shares',
    label: 'Risk %',
    kind: 'number',
    min: 0,
    max: 100,
    exclusiveMin: true,
    hint: 'What a blank quantity loses at its stop, of the net liquidation. The Budget is then the most the position costs',
    effect: 'Read at each order · Unset: a blank quantity is sized by the Budget',
  },
  {
    key: 'order_ticket', env: 'ORDER_TICKET',
    section: 'Trading',
    tab: 'Shares',
    label: 'Open shares from',
    kind: 'choice',
    options: ORDER_TICKETS,
    optionLabels: { dialog: 'Dialog', chart: 'Chart' },
    hint: 'Where Open Long and Open Short of shares are set and sent. The Ctrl+Shift shortcuts are not affected',
    effect: APPLIES,
  },
  {
    key: 'order_type', env: 'ORDER_TYPE',
    section: 'Trading',
    tab: 'Shares',
    label: 'Order type',
    kind: 'choice',
    options: ORDER_TYPES,
    effect: 'Read at each order',
  },
  {
    key: 'order_sl_percent', env: 'ORDER_SL_PERCENT',
    section: 'Trading',
    tab: 'Shares',
    label: 'Stop loss %',
    kind: 'number',
    min: 0,
    max: 100,
    effect: 'Read at each order · Unset: no stop loss',
  },
  {
    key: 'order_tp_percent', env: 'ORDER_TP_PERCENT',
    section: 'Trading',
    tab: 'Shares',
    label: 'Take profit %',
    kind: 'number',
    min: 0,
    max: 100,
    effect: 'Read at each order · Unset: no take profit',
  },
  {
    key: 'order_tp_r', env: 'ORDER_TP_R',
    section: 'Trading',
    tab: 'Shares',
    label: 'Take profit (× stop distance)',
    kind: 'number',
    min: 0,
    max: 100,
    exclusiveMin: true,
    hint: 'With a stop, instead of Take profit %: 2 puts the target twice as far from the entry as the stop',
    effect: 'Read at each order · Unset: Take profit % is used',
  },
  {
    key: 'order_outside_rth_offset_percent', env: 'ORDER_OUTSIDE_RTH_OFFSET_PERCENT',
    section: 'Trading',
    tab: 'Shares',
    label: 'Pre/post-market limit offset %',
    kind: 'number',
    min: 0.05,
    max: 10,
    hint: "Outside regular hours stops and closes are sent as limits: how far past the stop's trigger, or the quote when closing, the limit is",
    effect: 'Read at each order',
  },
  {
    key: 'fut_budget_percent', env: 'FUT_BUDGET_PERCENT',
    section: 'Trading',
    tab: 'Futures',
    label: 'Budget %',
    kind: 'number',
    min: 0,
    max: 100,
    exclusiveMin: true,
    hint: 'The most margin an Open ties up, of the cash',
    effect: 'Read at each order · Unset: no margin cap',
  },
  {
    key: 'fut_risk_percent', env: 'FUT_RISK_PERCENT',
    section: 'Trading',
    tab: 'Futures',
    label: 'Risk %',
    kind: 'number',
    min: 0,
    max: 100,
    exclusiveMin: true,
    hint: 'What a blank quantity loses at its stop, of the net liquidation',
    effect: 'Read at each order · Unset: a blank quantity is sized by the Budget',
  },
  {
    key: 'fut_order_ticket', env: 'FUT_ORDER_TICKET',
    section: 'Trading',
    tab: 'Futures',
    label: 'Open futures from',
    kind: 'choice',
    options: ORDER_TICKETS,
    optionLabels: { dialog: 'Dialog', chart: 'Chart' },
    hint: 'Where Open Long and Open Short of futures are set and sent. The Ctrl+Shift shortcuts are not affected',
    effect: APPLIES,
  },
  {
    key: 'fut_order_type', env: 'FUT_ORDER_TYPE',
    section: 'Trading',
    tab: 'Futures',
    label: 'Order type',
    kind: 'choice',
    options: ORDER_TYPES,
    effect: 'Read at each order',
  },
  {
    key: 'fut_sl_percent', env: 'FUT_SL_PERCENT',
    section: 'Trading',
    tab: 'Futures',
    label: 'Stop loss %',
    kind: 'number',
    min: 0,
    max: 100,
    hint: 'An Open of a future always needs a stop. 0.15% of NQ at 25,000 is 37.5 points',
    effect: 'Read at each order · Unset: the stop must be typed',
  },
  {
    key: 'fut_tp_percent', env: 'FUT_TP_PERCENT',
    section: 'Trading',
    tab: 'Futures',
    label: 'Take profit %',
    kind: 'number',
    min: 0,
    max: 100,
    effect: 'Read at each order · Unset: no take profit',
  },
  {
    key: 'fut_tp_r', env: 'FUT_TP_R',
    section: 'Trading',
    tab: 'Futures',
    label: 'Take profit (× stop distance)',
    kind: 'number',
    min: 0,
    max: 100,
    exclusiveMin: true,
    hint: 'Instead of Take profit %: 2 puts the target twice as far from the entry as the stop',
    effect: 'Read at each order · Unset: Take profit % is used',
  },
  {
    key: 'opt_budget_percent', env: 'OPT_BUDGET_PERCENT',
    section: 'Trading',
    tab: 'Options',
    label: 'Budget %',
    kind: 'number',
    min: 0,
    max: 100,
    exclusiveMin: true,
    effect: 'Read at each order · Unset: no opening by budget',
  },
  {
    key: 'opt_risk_percent', env: 'OPT_RISK_PERCENT',
    section: 'Trading',
    tab: 'Options',
    label: 'Risk %',
    kind: 'number',
    min: 0,
    max: 100,
    exclusiveMin: true,
    hint: 'What a blank quantity is estimated to lose at its stop, or its whole premium with none, of the net liquidation. The Budget is then the most it costs',
    effect: 'Read at each order · Unset: a blank quantity is sized by the Budget',
  },
  {
    key: 'opt_order_type', env: 'OPT_ORDER_TYPE',
    section: 'Trading',
    tab: 'Options',
    label: 'Order type',
    kind: 'choice',
    options: ORDER_TYPES,
    effect: 'Read at each order',
  },
  {
    key: 'opt_sl_percent', env: 'OPT_SL_PERCENT',
    section: 'Trading',
    tab: 'Options',
    label: 'Stop loss %',
    kind: 'number',
    min: 0,
    max: 100,
    effect: 'Read at each order · Unset: no stop loss',
  },
  {
    key: 'opt_tp_percent', env: 'OPT_TP_PERCENT',
    section: 'Trading',
    tab: 'Options',
    label: 'Take profit %',
    kind: 'number',
    min: 0,
    max: 100,
    effect: 'Read at each order · Unset: no take profit',
  },
  {
    key: 'opt_selection', env: 'OPT_SELECTION',
    section: 'Trading',
    tab: 'Options',
    label: 'Contract selection',
    kind: 'choice',
    options: OPT_SELECTIONS,
    effect: 'Read at each order',
  },
  {
    key: 'opt_order_ticket', env: 'OPT_ORDER_TICKET',
    section: 'Trading',
    tab: 'Options',
    label: 'Open options from',
    kind: 'choice',
    options: ORDER_TICKETS,
    optionLabels: { dialog: 'Dialog', chart: 'Chart' },
    hint: 'Where Buy Call and Buy Put are set and sent. On the chart their stop and take profit are prices of the underlying. The Ctrl+Shift shortcuts are not affected',
    unusedWith: { key: 'opt_selection', value: 'manual', why: 'With the manual contract selection it is always the dialog' },
    effect: APPLIES,
  },
  {
    key: 'opt_min_volume', env: 'OPT_MIN_VOLUME',
    section: 'Trading',
    tab: 'Options',
    label: 'Min volume',
    kind: 'integer',
    min: 0,
    max: 1000000,
    effect: 'Read at each order',
  },
  {
    key: 'opt_min_delta', env: 'OPT_MIN_DELTA',
    section: 'Trading',
    tab: 'Options',
    label: 'Min |delta|',
    kind: 'number',
    min: 0,
    max: 1,
    effect: 'Read at each order',
  },
  {
    key: 'opt_target_delta', env: 'OPT_TARGET_DELTA',
    section: 'Trading',
    tab: 'Options',
    label: 'Target delta',
    kind: 'number',
    min: 0,
    max: 1,
    effect: 'Read at each order',
  },
  {
    key: 'opt_num_strikes', env: 'OPT_NUM_STRIKES',
    section: 'Trading',
    tab: 'Options',
    label: 'Strikes per expiration',
    kind: 'integer',
    min: 1,
    max: 100,
    effect: 'Read at each order',
  },
  {
    key: 'opt_allow_0dte', env: 'OPT_ALLOW_0DTE',
    section: 'Trading',
    tab: 'Options',
    label: 'Allow 0DTE',
    kind: 'boolean',
    options: BOOLEANS,
    effect: 'Read at each order',
  },
  {
    key: 'opt_max_iv_rank', env: 'OPT_MAX_IV_RANK',
    section: 'Trading',
    tab: 'Options',
    label: 'Max IV rank',
    kind: 'number',
    min: 0,
    max: 1,
    hint: 'A fraction: 0.7 is 70%. A contract you pick yourself is only warned about',
    offable: true,
    effect: "Read at each order · Empty: the environment's value · off: no IV rank limit",
  },
  {
    key: 'opt_max_iv_hv_ratio', env: 'OPT_MAX_IV_HV_RATIO',
    section: 'Trading',
    tab: 'Options',
    label: 'Max IV / HV',
    kind: 'number',
    min: 0,
    max: 100,
    exclusiveMin: true,
    hint: 'Implied over historical volatility. A contract you pick yourself is only warned about',
    offable: true,
    effect: "Read at each order · Empty: the environment's value · off: no IV / HV limit",
  },
  {
    key: 'companion_min_interval_minutes', env: 'COMPANION_MIN_INTERVAL_MINUTES',
    section: 'AI Companion',
    label: 'Minutes between calls',
    kind: 'integer',
    min: 1,
    max: 120,
    hint: 'The least between two automatic calls about a ticker; what happens meanwhile goes in one',
    effect: APPLIES,
  },
  {
    key: 'companion_review_minutes', env: 'COMPANION_REVIEW_MINUTES',
    section: 'AI Companion',
    label: 'Review minutes',
    kind: 'integer',
    min: 1,
    max: 240,
    hint: 'How often a ticker with an open holding is looked at again',
    effect: APPLIES,
  },
  {
    key: 'companion_daily_calls', env: 'COMPANION_DAILY_CALLS',
    section: 'AI Companion',
    label: 'Automatic calls a day',
    kind: 'integer',
    min: 0,
    max: 1000,
    effect: APPLIES,
  },
  {
    key: 'companion_max_usage_percent', env: 'COMPANION_MAX_USAGE_PERCENT',
    section: 'AI Companion',
    label: 'Max 5-hour usage %',
    kind: 'integer',
    min: 1,
    max: 100,
    hint: "No automatic calls once the subscription's 5-hour window is this used",
    effect: APPLIES,
  },
]

/**
 * Whether a message from the backend tells the charts to load again: the
 * backend sends `settings` to every page when it applied a change that shows
 * (never for an equal set or the log level), so a page doesn't decide it.
 */
export function reloadsCharts(message: { type: string }): message is SettingsMessage {
  return message.type === 'settings'
}

/** A watchlist as typed: comma-separated, trimmed, upper case, each ticker once, blanks dropped. */
export function normalizeWatchlist(text: string): string[] {
  const seen = new Set<string>()
  for (const part of text.split(',')) {
    const symbol = part.trim().toUpperCase()
    if (symbol) seen.add(symbol)
  }
  return [...seen]
}

export type Parsed = { ok: true; value: SettingValue } | { ok: false; error: string }

/** What a choice is called on screen. */
export function optionLabel(setting: Setting, option: string): string {
  return setting.optionLabels?.[option] ?? option
}

function definition(key: string): Setting | undefined {
  return SETTINGS.find((s) => s.key === key)
}

/** What a field's control holds, as its value or the message to show under it. */
export function parseSetting(key: SettingKey, text: string): Parsed {
  const setting = definition(key)
  if (!setting) return { ok: false, error: 'Unknown setting' }
  const trimmed = text.trim()
  if (setting.offable && trimmed.toLowerCase() === 'off') return { ok: true, value: null }
  switch (setting.kind) {
    case 'text':
      return trimmed ? { ok: true, value: trimmed } : { ok: false, error: 'Enter a host' }
    case 'list': {
      const list = normalizeWatchlist(text)
      return list.length > MAX_TICKERS
        ? { ok: false, error: `At most ${MAX_TICKERS} tickers` }
        : { ok: true, value: list }
    }
    case 'choice': {
      const options = setting.options ?? []
      const option = options.find((o) => o.toLowerCase() === trimmed.toLowerCase())
      if (option !== undefined) return { ok: true, value: option }
      const names = options.map((o) => optionLabel(setting, o))
      const last = names[names.length - 1]
      return { ok: false, error: `Choose ${names.slice(0, -1).join(', ')} or ${last}` }
    }
    case 'boolean': {
      const lower = trimmed.toLowerCase()
      return lower === 'true' || lower === 'false'
        ? { ok: true, value: lower === 'true' }
        : { ok: false, error: 'Choose true or false' }
    }
    case 'integer':
    case 'number': {
      const whole = setting.kind === 'integer'
      const number = trimmed === '' ? NaN : Number(trimmed)
      const min = setting.min as number
      const valid =
        Number.isFinite(number) &&
        (!whole || Number.isInteger(number)) &&
        (setting.exclusiveMin ? number > min : number >= min) &&
        number <= (setting.max as number)
      if (valid) return { ok: true, value: number }
      const range = setting.exclusiveMin ? `over ${min}, up to ${setting.max}` : `from ${min} to ${setting.max}`
      const off = setting.offable ? ', or off' : ''
      return { ok: false, error: `Enter a ${whole ? 'whole number' : 'number'} ${range}${off}` }
    }
  }
}

/** The environment's values with the overrides laid over. */
export function effectiveOf(env: Values, overrides: Overrides): Values {
  return { ...env, ...overrides }
}

/** Whether the pre-market candles are on: the override over the environment's value, off with neither. */
export function premarketOn(env: Values | null, overrides: Overrides): boolean {
  return effectiveOf(env ?? {}, overrides).premarket_candles === true
}

/** The overrides with the pre-market setting flipped (the shortcut's), the others kept. */
export function toggledPremarket(env: Values | null, overrides: Overrides): Overrides {
  return { ...overrides, premarket_candles: !premarketOn(env, overrides) }
}

/** A stored value of a field, if it is of the right type and in range (a watchlist normalized). */
function validValue(key: string, raw: unknown): SettingValue | undefined {
  const setting = definition(key)
  if (!setting) return undefined
  if (setting.kind === 'list') {
    if (!Array.isArray(raw) || !raw.every((item) => typeof item === 'string')) return undefined
    const parsed = parseSetting(setting.key, raw.join(','))
    return parsed.ok ? parsed.value : undefined
  }
  if (setting.kind === 'boolean') return typeof raw === 'boolean' ? raw : undefined
  if (setting.offable && raw === null) return null
  const isNumeric = setting.kind === 'integer' || setting.kind === 'number'
  if (isNumeric ? typeof raw !== 'number' : typeof raw !== 'string') return undefined
  const parsed = parseSetting(setting.key, String(raw))
  if (!parsed.ok) return undefined
  // A text or choice must come back as stored (a choice in upper case only)
  return setting.kind === 'choice' && parsed.value !== raw ? undefined : parsed.value
}

// The kept state's key (ADR 0013): `{version: 1, overrides}`, which the backend reads at startup too
const KEY = 'settings'

/** The overrides kept, field by field: an unreadable or out-of-range field is dropped, none if nothing reads. */
export function loadSettings(): Overrides {
  const kept = prefs.get(KEY)
  if (typeof kept !== 'object' || kept === null || (kept as { version?: unknown }).version !== 1) return {}
  const stored = (kept as { overrides?: unknown }).overrides
  if (typeof stored !== 'object' || stored === null || Array.isArray(stored)) return {}
  const overrides: Record<string, SettingValue> = {}
  for (const [key, raw] of Object.entries(stored)) {
    const value = validValue(key, raw)
    if (value !== undefined) overrides[key] = value
  }
  return overrides
}

/**
 * Keeps the overrides to be sent to the backend, which applies them (the
 * kept state's route): for when its settings route could not take them, the
 * backend down. Sent again when it is back.
 */
export function saveSettings(overrides: Overrides) {
  prefs.set(KEY, { version: 1, overrides })
}

/** Lays in the overrides the backend took by the settings route: nothing is left to send. */
export function adoptSettings(overrides: Overrides) {
  prefs.adopt(KEY, { version: 1, overrides })
}

// The dialog's model: what its controls hold is text, resolved into overrides on Save

/** The text in the controls of the fields that have an override. */
export type Drafts = Partial<Record<SettingKey, string>>

export interface Section {
  name: string
  settings: Setting[]
}

/** The fields by section, in the table's order. */
export function sections(): Section[] {
  const result: Section[] = []
  for (const setting of SETTINGS) {
    const last = result[result.length - 1]
    if (last && last.name === setting.section) last.settings.push(setting)
    else result.push({ name: setting.section, settings: [setting] })
  }
  return result
}

/** The tabs of a section, in the table's order; none for a section without. */
export function tabsOf(sectionName: string): string[] {
  const tabs: string[] = []
  for (const setting of SETTINGS) {
    if (setting.section === sectionName && setting.tab && !tabs.includes(setting.tab)) tabs.push(setting.tab)
  }
  return tabs
}

/** The tab a field is in, none for one in a section without tabs. */
export function tabOf(key: string): string | undefined {
  return definition(key)?.tab
}

/** The tabs of a section with an invalid field, in order. */
export function tabsWithErrors(
  errors: Partial<Record<SettingKey, string>>,
  sectionName: string,
): string[] {
  return tabsOf(sectionName).filter((tab) =>
    SETTINGS.some((s) => s.section === sectionName && s.tab === tab && errors[s.key] !== undefined),
  )
}

/** A value as a control holds it. */
export function formatSetting(value: SettingValue): string {
  if (value === null) return 'off'
  return Array.isArray(value) ? value.join(', ') : String(value)
}

/** The environment's value of a field as its placeholder: `--` without an answer. */
export function envPlaceholder(env: Values | null, key: SettingKey): string {
  const value = env?.[key]
  if (value === undefined) return '--'
  // A percent the environment leaves unset is disabled
  if (value === null) return 'off'
  // A list of no tickers (the recorded tickers' default)
  if (Array.isArray(value) && value.length === 0) return 'none'
  return formatSetting(value)
}

/** Why a setting doesn't count with what another says now (its text typed, else the environment's); null if it does. */
export function unusedReason(setting: Setting, drafts: Partial<Record<SettingKey, string>>, env: Values | null): string | null {
  const { unusedWith: with_ } = setting
  if (!with_) return null
  return (drafts[with_.key] || envPlaceholder(env, with_.key)) === with_.value ? with_.why : null
}

/** The controls' text for the overrides kept. */
export function draftsOf(overrides: Overrides): Drafts {
  const drafts: Record<string, string> = {}
  for (const [key, value] of Object.entries(overrides)) drafts[key] = formatSetting(value)
  return drafts
}

/** The overrides the drafts make, and the message of each draft that is invalid (left out of them). */
export function resolveDrafts(drafts: Drafts): {
  overrides: Overrides
  errors: Partial<Record<SettingKey, string>>
} {
  const overrides: Record<string, SettingValue> = {}
  const errors: Partial<Record<SettingKey, string>> = {}
  for (const setting of SETTINGS) {
    const text = drafts[setting.key]
    if (text === undefined) continue
    // A cleared field has no override (a watchlist's empty text is an override of none)
    if (setting.kind !== 'list' && text.trim() === '') continue
    const parsed = parseSetting(setting.key, text)
    if (parsed.ok) overrides[setting.key] = parsed.value
    else errors[setting.key] = parsed.error
  }
  return { overrides, errors }
}

/** The section a field is in. */
export function sectionOf(key: string): string | undefined {
  return definition(key)?.section
}

/** The sections with an invalid field, in the table's order. */
export function sectionsWithErrors(errors: Partial<Record<SettingKey, string>>): string[] {
  return sections()
    .filter((section) => section.settings.some((setting) => errors[setting.key] !== undefined))
    .map((section) => section.name)
}
