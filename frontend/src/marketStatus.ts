// The US market's session (pre-market, open, post-market or closed) for the top bar's indicator. Pure.

export type Session = 'pre' | 'open' | 'post' | 'closed'

/** A stretch of trading, by its first and last instant in Unix seconds. */
export type Span = { start: number; end: number }

/** The hours IB lists: the regular sessions and the extended ones (pre-market through post-market), a closed day with none. */
export type Hours = { regular: readonly Span[]; extended: readonly Span[] }

const within = (spans: readonly Span[], seconds: number) =>
  spans.some((span) => span.start <= seconds && seconds < span.end)

// The fixed hours, in minutes from midnight ET, for when IB's aren't known: no holidays
const PRE_START = 4 * 60
const OPEN = 9 * 60 + 30
const CLOSE = 16 * 60
const POST_END = 20 * 60

const parts = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

function fixedSession(now: Date): Session {
  const found = Object.fromEntries(parts.formatToParts(now).map((part) => [part.type, part.value]))
  if (found.weekday === 'Sat' || found.weekday === 'Sun') return 'closed'
  const minutes = Number(found.hour) * 60 + Number(found.minute)
  if (minutes >= POST_END || minutes < PRE_START) return 'closed'
  if (minutes < OPEN) return 'pre'
  return minutes < CLOSE ? 'open' : 'post'
}

/**
 * The session at now: by IB's hours when they're known (so holidays and half days count), else by the fixed ones.
 * Inside a regular span is open; inside an extended one, pre-market before that day's regular span and post-market after it.
 */
export function sessionAt(now: Date, hours: Hours | null): Session {
  if (!hours) return fixedSession(now)
  const seconds = now.getTime() / 1000
  if (within(hours.regular, seconds)) return 'open'
  const extended = hours.extended.find((span) => span.start <= seconds && seconds < span.end)
  if (!extended) return 'closed'
  const opensAfter = hours.regular.some((span) => span.start >= seconds && span.start < extended.end)
  return opensAfter ? 'pre' : 'post'
}

const STEP_SECONDS = 30 * 60
const LOOKAHEAD_SECONDS = 8 * 24 * 3600

// What each session beginning means to say, by the session that comes next
const NEXT_PHRASE: Record<Session, string> = {
  pre: 'Pre-market starts',
  open: 'Opens',
  post: 'Closes',
  closed: 'Post-market ends',
}

/** 5h 14m: a duration in seconds, in days and hours from a day on, in hours and minutes from an hour, else minutes. */
function duration(seconds: number): string {
  const minutes = Math.max(1, Math.floor(seconds / 60))
  const days = Math.floor(minutes / 1440)
  const hours = Math.floor((minutes % 1440) / 60)
  const rest = minutes % 60
  if (days) return hours ? `${days}d ${hours}h` : `${days}d`
  if (hours) return rest ? `${hours}h ${rest}m` : `${hours}h`
  return `${rest}m`
}

/**
 * The tooltip's note on the next change of session: "Opens in 5h 14m". Every change falls on a half hour, so the
 * next one is found stepping by half hours; none within 8 days gives an empty note.
 */
export function nextChangeNote(now: Date, hours: Hours | null): string {
  const seconds = now.getTime() / 1000
  const current = sessionAt(now, hours)
  for (let at = (Math.floor(seconds / STEP_SECONDS) + 1) * STEP_SECONDS; at - seconds <= LOOKAHEAD_SECONDS; at += STEP_SECONDS) {
    const next = sessionAt(new Date(at * 1000), hours)
    if (next !== current) return `${NEXT_PHRASE[next]} in ${duration(at - seconds)}`
  }
  return ''
}

const clockParts = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})

/** Tue Nov 17, 04:16:12 ET: the weekday, date and 24-hour time in ET. */
export function clockLabel(now: Date): string {
  const found = Object.fromEntries(clockParts.formatToParts(now).map((part) => [part.type, part.value]))
  return `${found.weekday} ${found.month} ${found.day}, ${found.hour}:${found.minute}:${found.second} ET`
}
