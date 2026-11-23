// The backend's logs panel's model (spec 47, ADR 0016): the entries the
// backend streams, merged and filtered, and the panel's state kept (ADR 0013)

import { prefs } from './prefs.ts'

export type LogLevel = 'DEBUG' | 'INFO' | 'WARNING' | 'ERROR' | 'CRITICAL'

export type LogEntry = {
  id: number
  // Unix milliseconds
  ts: number
  level: LogLevel
  logger: string
  message: string
}

/** The message with the logs: the kept ones (`reset`, what the page has is replaced) or a burst of new ones. */
export type LogsMessage = { type: 'logs'; entries: LogEntry[]; reset: boolean }

// What the page holds of them at most, as the backend does
export const MAX_ENTRIES = 2000

export const LEVELS: readonly LogLevel[] = ['DEBUG', 'INFO', 'WARNING', 'ERROR', 'CRITICAL']

// The least the panel is wide, and the most of the window
export const MIN_LOGS_WIDTH = 320
const MAX_LOGS_SHARE = 0.6

/** The panel's state kept: whether it's open, how wide, the least level shown and whether lines wrap. */
export type LogsState = { open: boolean; width: number; level: LogLevel; wrap: boolean }

export const DEFAULT_LOGS: LogsState = { open: false, width: 480, level: 'DEBUG', wrap: false }

const KEY = 'logs'

/** A width as the panel can be: whole pixels, at least the least and at most 60 % of the window. */
export function clampLogsWidth(width: number, windowWidth: number): number {
  const most = Math.max(MIN_LOGS_WIDTH, Math.floor(windowWidth * MAX_LOGS_SHARE))
  return Math.max(MIN_LOGS_WIDTH, Math.min(Math.round(width), most))
}

/** Value read as the panel's state, a field it hasn't a valid value for as at first. */
export function logsOf(value: unknown): LogsState {
  const kept = value && typeof value === 'object' ? (value as Record<string, unknown>) : null
  const width = kept?.width
  const level = kept?.level
  return {
    open: kept?.open === true,
    width:
      typeof width === 'number' && Number.isFinite(width) && width > 0 ? width : DEFAULT_LOGS.width,
    level: LEVELS.includes(level as LogLevel) ? (level as LogLevel) : DEFAULT_LOGS.level,
    wrap: kept?.wrap === true,
  }
}

export function loadLogs(): LogsState {
  return logsOf(prefs.get(KEY))
}

export function saveLogs(state: LogsState) {
  prefs.set(KEY, state)
}

/** The entries after a message: replaced by a reset one's, else with the new ones added (a repeated id once), the last MAX_ENTRIES. */
export function receiveLogs(before: readonly LogEntry[], message: LogsMessage): LogEntry[] {
  if (message.reset) return message.entries.slice(-MAX_ENTRIES)
  const last = before.length ? before[before.length - 1].id : 0
  const fresh = message.entries.filter((entry) => entry.id > last)
  if (fresh.length === 0) return before as LogEntry[]
  return [...before, ...fresh].slice(-MAX_ENTRIES)
}

/** The id of the last entry, 0 with none: what to ask the backend for the ones after. */
export function lastId(entries: readonly LogEntry[]): number {
  return entries.length ? entries[entries.length - 1].id : 0
}

/** The entries from a level up whose logger or message has the text (any case). */
export function visibleEntries(
  entries: readonly LogEntry[],
  level: LogLevel,
  search: string,
): LogEntry[] {
  const floor = LEVELS.indexOf(level)
  const needle = search.trim().toLowerCase()
  return entries.filter(
    (entry) =>
      LEVELS.indexOf(entry.level) >= floor &&
      (needle === '' ||
        entry.message.toLowerCase().includes(needle) ||
        entry.logger.toLowerCase().includes(needle)),
  )
}

const clock = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  fractionalSecondDigits: 3,
  hourCycle: 'h23',
})

/** 15:44:12.345, in ET, for a time in Unix milliseconds. */
export function logTime(ts: number): string {
  return clock.format(ts)
}

/** The entries as the text the panel copies: a line each. */
export function logText(entries: readonly LogEntry[]): string {
  return entries
    .map((entry) => `${logTime(entry.ts)} ${entry.level.padEnd(8)} ${entry.logger}: ${entry.message}`)
    .join('\n')
}

/** The message that has the backend send the logs while the panel is open, and stop when it is not. */
export function watchLogsMessage(open: boolean): string {
  return JSON.stringify({ type: open ? 'watch_logs' : 'unwatch_logs' })
}
