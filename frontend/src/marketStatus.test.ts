import { describe, expect, test } from 'vitest'
import { clockLabel, nextChangeNote, sessionAt, type Hours } from './marketStatus.ts'

// Tue 2026-11-17, ET (UTC-5): 04:16 is 09:16 UTC
const at = (hour: number, minute = 0, day = 17) => new Date(Date.UTC(2026, 10, day, hour + 5, minute))

describe('sessionAt, with no hours from IB (the fixed ones)', () => {
  test('is pre-market from 4:00 to 9:30 ET', () => {
    expect(sessionAt(at(4, 16), null)).toBe('pre')
  })

  test('changes at 4:00, 9:30, 16:00 and 20:00 ET, each moment belonging to the session it starts', () => {
    expect(sessionAt(at(3, 59), null)).toBe('closed')
    expect(sessionAt(at(4), null)).toBe('pre')
    expect(sessionAt(at(9, 29), null)).toBe('pre')
    expect(sessionAt(at(9, 30), null)).toBe('open')
    expect(sessionAt(at(15, 59), null)).toBe('open')
    expect(sessionAt(at(16), null)).toBe('post')
    expect(sessionAt(at(19, 59), null)).toBe('post')
    expect(sessionAt(at(20), null)).toBe('closed')
  })

  test('is closed on a Saturday and a Sunday, at any hour', () => {
    expect(sessionAt(at(10, 0, 21), null)).toBe('closed')
    expect(sessionAt(at(10, 0, 22), null)).toBe('closed')
  })
})

// A span from two ET clock times of the 17th, by their Unix seconds
const span = (from: [number, number?], to: [number, number?]) => ({
  start: at(...from).getTime() / 1000,
  end: at(...to).getTime() / 1000,
})

describe('sessionAt, with the hours IB lists', () => {
  const normal: Hours = { regular: [span([9, 30], [16])], extended: [span([4], [20])] }
  const halfDay: Hours = { regular: [span([9, 30], [13])], extended: [span([4], [17])] }
  // A weekday IB lists as closed: no span of it
  const holiday: Hours = { regular: [], extended: [] }

  test('are the same sessions as the fixed ones on a normal day', () => {
    expect(sessionAt(at(5), normal)).toBe('pre')
    expect(sessionAt(at(12), normal)).toBe('open')
    expect(sessionAt(at(18), normal)).toBe('post')
    expect(sessionAt(at(21), normal)).toBe('closed')
  })

  test('make a half day open until 13:00, post-market until 17:00', () => {
    expect(sessionAt(at(12, 59), halfDay)).toBe('open')
    expect(sessionAt(at(14), halfDay)).toBe('post')
    expect(sessionAt(at(17), halfDay)).toBe('closed')
  })

  test('make a holiday closed on a weekday', () => {
    expect(sessionAt(at(10), holiday)).toBe('closed')
  })
})

describe('nextChangeNote', () => {
  test('says when the next session starts, from minutes to days', () => {
    expect(nextChangeNote(at(4, 16), null)).toBe('Opens in 5h 14m')
    expect(nextChangeNote(at(9, 0), null)).toBe('Opens in 30m')
    expect(nextChangeNote(at(15), null)).toBe('Closes in 1h')
    expect(nextChangeNote(at(18), null)).toBe('Post-market ends in 2h')
    // Friday 20:00 to Monday 04:00 is 2 days and 8 hours
    expect(nextChangeNote(at(20, 0, 20), null)).toBe('Pre-market starts in 2d 8h')
  })

  test('follows IB\'s hours, a half day closing at 13:00', () => {
    const halfDay: Hours = { regular: [span([9, 30], [13])], extended: [span([4], [17])] }
    expect(nextChangeNote(at(11), halfDay)).toBe('Closes in 2h')
  })
})

describe('clockLabel', () => {
  test('is the weekday, date and 24-hour time in ET, with seconds', () => {
    expect(clockLabel(new Date(Date.UTC(2026, 10, 17, 9, 16, 12)))).toBe('Tue Nov 17, 04:16:12 ET')
    expect(clockLabel(new Date(Date.UTC(2026, 10, 17, 20, 5, 9)))).toBe('Tue Nov 17, 15:05:09 ET')
  })

  test('is in ET whatever the browser\'s zone, summer time included', () => {
    expect(clockLabel(new Date(Date.UTC(2026, 6, 4, 13, 30, 0)))).toBe('Sat Jul 4, 09:30:00 ET')
  })
})
