import { describe, expect, it } from 'vitest'
import {
  clampLogsWidth,
  DEFAULT_LOGS,
  lastId,
  logsOf,
  logText,
  MAX_ENTRIES,
  receiveLogs,
  visibleEntries,
  watchLogsMessage,
  type LogEntry,
} from './logs.ts'

const entry = (id: number, level: LogEntry['level'] = 'INFO', message = `m${id}`): LogEntry => ({
  id,
  ts: Date.UTC(2026, 10, 19, 20, 44, 12, 345),
  level,
  logger: 'src.api',
  message,
})

describe('receiveLogs', () => {
  it('replaces what it has with a reset message', () => {
    const got = receiveLogs([entry(1)], { type: 'logs', entries: [entry(5), entry(6)], reset: true })
    expect(got.map((e) => e.id)).toEqual([5, 6])
  })
  it('adds new entries once and keeps the last ones', () => {
    const before = [entry(1), entry(2)]
    expect(receiveLogs(before, { type: 'logs', entries: [entry(2), entry(3)], reset: false }).map((e) => e.id)).toEqual([1, 2, 3])
    const many = Array.from({ length: MAX_ENTRIES }, (_, n) => entry(n + 1))
    const got = receiveLogs(many, { type: 'logs', entries: [entry(MAX_ENTRIES + 1)], reset: false })
    expect(got).toHaveLength(MAX_ENTRIES)
    expect(lastId(got)).toBe(MAX_ENTRIES + 1)
  })
})

describe('visibleEntries', () => {
  const all = [entry(1, 'DEBUG', 'tick'), entry(2, 'WARNING', 'Slow depth'), entry(3, 'ERROR', 'Boom')]
  it('filters by level and by text in the message or the logger', () => {
    expect(visibleEntries(all, 'WARNING', '').map((e) => e.id)).toEqual([2, 3])
    expect(visibleEntries(all, 'DEBUG', 'slow').map((e) => e.id)).toEqual([2])
    expect(visibleEntries(all, 'DEBUG', 'SRC.API')).toHaveLength(3)
  })
})

describe('the kept state', () => {
  it('reads a bad value as the default', () => {
    expect(logsOf(null)).toEqual(DEFAULT_LOGS)
    expect(logsOf({ open: true, width: -1, level: 'LOUD', wrap: 1 })).toEqual({ ...DEFAULT_LOGS, open: true })
    expect(logsOf({ open: true, width: 600, level: 'ERROR', wrap: true })).toEqual({ open: true, width: 600, level: 'ERROR', wrap: true })
  })
  it('clamps the width', () => {
    expect(clampLogsWidth(100, 1600)).toBe(320)
    expect(clampLogsWidth(5000, 1000)).toBe(600)
  })
})

describe('text and messages', () => {
  it('copies a line per entry with the ET time', () => {
    expect(logText([entry(1, 'INFO', 'hi')])).toBe('15:44:12.345 INFO     src.api: hi')
  })
  it('asks the backend to watch or stop', () => {
    expect(JSON.parse(watchLogsMessage(true))).toEqual({ type: 'watch_logs' })
    expect(JSON.parse(watchLogsMessage(false))).toEqual({ type: 'unwatch_logs' })
  })
})
