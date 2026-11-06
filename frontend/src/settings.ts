// The settings' model (spec 24, ADR 0005): the fields the backend lets the page override, their ranges, and the
// overrides this browser keeps. Pure but for keeping them.

export type SettingKey =
  | 'IB_HOST'
  | 'IB_CLIENT_ID'
  | 'GEX_WATCHLIST'
  | 'GEX_CYCLE_SECONDS'
  | 'GEX_BATCH_SIZE'
  | 'GEX_BATCH_TIMEOUT'
  | 'GEX_EM_MULTIPLE'
  | 'GEX_STRIKE_WINDOW_PCT'
  | 'LIQ_WATCHLIST'
  | 'LIQ_DEPTH_ROWS'
  | 'LIQ_SAMPLE_SECONDS'
  | 'CANDLE_HISTORY_SESSIONS'
  | 'LOG_LEVEL'

export const LOG_LEVELS = ['DEBUG', 'INFO', 'WARNING', 'ERROR'] as const
export type LogLevel = (typeof LOG_LEVELS)[number]

/** A value of a setting: text, a number, a list of tickers or a log level. */
export type SettingValue = string | number | string[]

/** The overrides: a field absent has none; a watchlist of `[]` is an override of none. */
export type Overrides = Partial<Record<SettingKey, SettingValue>>

/** What the environment gave, or what is in effect: every field. */
export type Values = Partial<Record<SettingKey, SettingValue>>

export type SettingKind = 'text' | 'integer' | 'number' | 'list' | 'choice'

export interface Setting {
  key: SettingKey
  section: string
  label: string
  kind: SettingKind
  /** Inclusive range of a number (and the integers). */
  min?: number
  max?: number
  /** The choices of a `choice`. */
  options?: readonly string[]
  /** When a change takes effect. */
  effect: string
}

export const MAX_TICKERS = 30

const NEXT_CYCLE = 'Takes effect from the next cycle'
const NEXT_OPEN = 'Takes effect from the next market open'

export const SETTINGS: readonly Setting[] = [
  { key: 'IB_HOST', section: 'Connection', label: 'IB host', kind: 'text', effect: 'Reconnects to IB' },
  {
    key: 'IB_CLIENT_ID',
    section: 'Connection',
    label: 'Client ID',
    kind: 'integer',
    min: 0,
    max: 999999,
    effect: 'Reconnects to IB',
  },
  { key: 'GEX_WATCHLIST', section: 'GEX recording', label: 'Recorded tickers', kind: 'list', effect: NEXT_CYCLE },
  {
    key: 'GEX_CYCLE_SECONDS',
    section: 'GEX recording',
    label: 'Cycle seconds',
    kind: 'number',
    min: 10,
    max: 3600,
    effect: NEXT_CYCLE,
  },
  {
    key: 'GEX_BATCH_SIZE',
    section: 'GEX recording',
    label: 'Batch size',
    kind: 'integer',
    min: 1,
    max: 100,
    effect: NEXT_CYCLE,
  },
  {
    key: 'GEX_BATCH_TIMEOUT',
    section: 'GEX recording',
    label: 'Batch timeout',
    kind: 'number',
    min: 0.5,
    max: 30,
    effect: NEXT_CYCLE,
  },
  {
    key: 'GEX_EM_MULTIPLE',
    section: 'GEX recording',
    label: 'Expected-move multiple',
    kind: 'number',
    min: 0.5,
    max: 5,
    effect: NEXT_CYCLE,
  },
  {
    key: 'GEX_STRIKE_WINDOW_PCT',
    section: 'GEX recording',
    label: 'Strike window %',
    kind: 'number',
    min: 0.5,
    max: 20,
    effect: NEXT_CYCLE,
  },
  { key: 'LIQ_WATCHLIST', section: 'Liquidity', label: 'Recorded tickers', kind: 'list', effect: NEXT_OPEN },
  {
    key: 'LIQ_DEPTH_ROWS',
    section: 'Liquidity',
    label: 'Depth rows',
    kind: 'integer',
    min: 1,
    max: 50,
    effect: NEXT_OPEN,
  },
  {
    key: 'LIQ_SAMPLE_SECONDS',
    section: 'Liquidity',
    label: 'Sample seconds',
    kind: 'number',
    min: 0.5,
    max: 60,
    effect: NEXT_OPEN,
  },
  {
    key: 'CANDLE_HISTORY_SESSIONS',
    section: 'Candles',
    label: 'History sessions',
    kind: 'integer',
    min: 1,
    max: 60,
    effect: 'Takes effect from the next load',
  },
  {
    key: 'LOG_LEVEL',
    section: 'Logging',
    label: 'Log level',
    kind: 'choice',
    options: LOG_LEVELS,
    effect: 'Takes effect at once',
  },
]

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

function definition(key: string): Setting | undefined {
  return SETTINGS.find((s) => s.key === key)
}

/** What a field's control holds, as its value or the message to show under it. */
export function parseSetting(key: SettingKey, text: string): Parsed {
  const setting = definition(key)
  if (!setting) return { ok: false, error: 'Unknown setting' }
  const trimmed = text.trim()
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
      const upper = trimmed.toUpperCase()
      return setting.options?.includes(upper)
        ? { ok: true, value: upper }
        : { ok: false, error: `Choose ${LOG_LEVELS.slice(0, -1).join(', ')} or ${LOG_LEVELS[LOG_LEVELS.length - 1]}` }
    }
    case 'integer':
    case 'number': {
      const whole = setting.kind === 'integer'
      const number = trimmed === '' ? NaN : Number(trimmed)
      const valid =
        Number.isFinite(number) &&
        (!whole || Number.isInteger(number)) &&
        number >= (setting.min as number) &&
        number <= (setting.max as number)
      return valid
        ? { ok: true, value: number }
        : {
            ok: false,
            error: `Enter a ${whole ? 'whole number' : 'number'} from ${setting.min} to ${setting.max}`,
          }
    }
  }
}

/** The environment's values with the overrides laid over. */
export function effectiveOf(env: Values, overrides: Overrides): Values {
  return { ...env, ...overrides }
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
  const isNumeric = setting.kind === 'integer' || setting.kind === 'number'
  if (isNumeric ? typeof raw !== 'number' : typeof raw !== 'string') return undefined
  const parsed = parseSetting(setting.key, String(raw))
  if (!parsed.ok) return undefined
  // A text or choice must come back as stored (a choice in upper case only)
  return setting.kind === 'choice' && parsed.value !== raw ? undefined : parsed.value
}

// Where this browser keeps the overrides
const KEY = 'trade-gamma.settings'

/** The overrides this browser kept, field by field: an unreadable or out-of-range field is dropped, none if nothing reads. */
export function loadSettings(): Overrides {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    if (typeof kept !== 'object' || kept === null || (kept as { version?: unknown }).version !== 1) return {}
    const stored = (kept as { overrides?: unknown }).overrides
    if (typeof stored !== 'object' || stored === null || Array.isArray(stored)) return {}
    const overrides: Record<string, SettingValue> = {}
    for (const [key, raw] of Object.entries(stored)) {
      const value = validValue(key, raw)
      if (value !== undefined) overrides[key] = value
    }
    return overrides
  } catch {
    return {}
  }
}

/** Keeps the overrides in this browser, if it lets them be kept. */
export function saveSettings(overrides: Overrides) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ version: 1, overrides }))
  } catch {
    // Not kept: the next page load starts with none
  }
}
