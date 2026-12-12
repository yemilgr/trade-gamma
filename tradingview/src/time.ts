// Times as the app writes them (ADR 0001): a 24-hour clock in New York's time

const clock = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})

const day = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  month: 'short',
  day: 'numeric',
})

const dayKey = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' })

/** "15:44:12 ET" for an instant of today's (New York's), else "Oct 24, 15:44:12 ET". */
export function formatEt(iso: string, now: Date = new Date()): string {
  const at = new Date(iso)
  const time = `${clock.format(at)} ET`
  return dayKey.format(at) === dayKey.format(now) ? time : `${day.format(at)}, ${time}`
}
