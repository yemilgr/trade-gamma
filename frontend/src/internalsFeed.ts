// The market internals' session in progress (spec 65), scored once for every
// chart with the MIS on: loaded whole, then changed minute by minute by what's
// heard. Out of React's state: a minute a second re-renders only who listens,
// and a price tick never gets here. Pure but for the request it's given.

import { scoreSession, withMinute, type MisMarket, type ScoreSession } from './internals.ts'
import { MINUTE } from './replay.ts'
import type { Internals, InternalsMessage, InternalsNotice } from './types.ts'

/** A session as it's known now; another object each time it changes. */
export type InternalsView = {
  // Its date
  date: string
  session: ScoreSession
  // The first minute with its ADD and VOLD recorded, null with none
  recordedFrom: number | null
  // Why some are missing: what the backend says, or that it's gone
  notice: InternalsNotice | 'no_backend' | null
  // The minute it's read at, of a session not followed live: a past one's, or
  // where a replay is. Absent, the time now
  at?: number
}

/** Hears the time of the first minute that changed, or null: the whole session did. */
export type InternalsListener = (from: number | null) => void

/** What a chart draws the MIS from. Its functions need no `this`, as useSyncExternalStore calls them. */
export type InternalsSource = {
  /** The session, null until it loads. */
  view: () => InternalsView | null
  /** Whether none is held because it couldn't be loaded. */
  failed: () => boolean
  /** Hear each change of it; returns what stops hearing them. */
  subscribe: (listener: InternalsListener) => () => void
}

// How long after a request that failed it's made again
const RETRY_SECONDS = 15
// How long with nothing heard before it's asked for again: in the session the
// backend sends a minute at least each time one ends
const QUIET_SECONDS = 75
// And after an answer some of which IB refused, or failed to give: each takes
// up to four of the few histories IB gives in ten minutes
const REFUSED_SECONDS = 180

/** Whether some of the histories are missing, which no minute that comes brings. */
const lacksHistory = (notice: InternalsView['notice']) =>
  notice === 'subscription' || notice === 'other_session' || notice === 'history'

/** The session in progress, or the last one: what the charts in the live view draw. Or, if past, a past one. */
export class InternalsFeed implements InternalsSource {
  private readonly fetch: () => Promise<Internals>
  private readonly past: boolean
  // The time, in Unix seconds
  private readonly now: () => number
  private readonly listeners = new Set<InternalsListener>()
  private market: MisMarket = 'NYSE'
  private current: InternalsView | null = null
  private on = false
  // The request whose answer is waited for, and what was heard since it was made
  private request: object | null = null
  private heard: InternalsMessage[] = []
  // The last minute out of the session held that had it asked for again
  private askedFor: number | null = null
  // Whether the last request failed, when it ended, and when something last came
  private lost = false
  private askedAt = 0
  private heardAt = 0

  constructor(fetch: () => Promise<Internals>, past = false, now: () => number = () => Date.now() / 1000) {
    this.fetch = fetch
    this.past = past
    this.now = now
  }

  readonly view = () => this.current

  readonly failed = () => this.lost && this.current === null

  readonly subscribe = (listener: InternalsListener) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** Score market's, the session held too. */
  setMarket(market: MisMarket) {
    if (market === this.market) return
    this.market = market
    if (!this.current) return
    const { open, close, points } = this.current.session
    const session = scoreSession({ open, close, minutes: points.map((point) => point.raw) }, market)
    this.show({ ...this.current, session }, null)
  }

  /** Ask for the session, again if it's held: that one stays until the answer comes, and if none does. */
  load() {
    this.on = true
    const request = {}
    this.request = request
    this.heard = []
    this.fetch().then(
      (answer) => {
        if (this.request !== request) return
        this.request = null
        this.lost = false
        this.askedAt = this.heardAt = this.now()
        this.show(this.viewOf(answer), null)
      },
      () => {
        if (this.request !== request) return
        this.request = null
        this.lost = true
        this.askedAt = this.now()
        if (!this.current) this.tell(null)
      },
    )
  }

  /**
   * One look at the clock, every few seconds: ask for the session again if
   * the last request failed, if a history is missing, or if nothing comes
   * and something is amiss: the session is open by its bounds (a half day's
   * can be wrong until IB tells its hours), or there's a notice, which out of
   * the session no message takes down.
   */
  look() {
    if (!this.on || this.request) return
    const now = this.now()
    if (this.lost) {
      if (now - this.askedAt >= RETRY_SECONDS) this.load()
      return
    }
    if (!this.current) return
    const { session, notice } = this.current
    if (lacksHistory(notice)) {
      if (now - this.askedAt >= REFUSED_SECONDS) this.load()
      return
    }
    const within = !this.past && now >= session.open && now < session.close
    if (!within && notice === null) return
    const since = within ? Math.max(this.heardAt, session.open) : this.heardAt
    if (now - since >= QUIET_SECONDS) this.load()
  }

  /** The backend went away: nothing comes until it's back. */
  backendGone() {
    if (this.current) this.show({ ...this.current, notice: 'no_backend' }, null)
  }

  /** A minute heard live, in progress or closed. */
  receive(message: InternalsMessage) {
    if (!this.on) return
    this.heardAt = this.now()
    if (this.request) this.heard.push(message)
    const { time } = message.minute
    const session = this.current?.session
    if (this.current && session && time >= session.open && time < session.close) {
      // What was missing can be had now, or the backend has it: another page asked
      const given = lacksHistory(this.current.notice) && message.notice === null
      this.show(
        {
          ...this.current,
          session: withMinute(session, message.minute),
          recordedFrom: message.recorded_from ?? this.current.recordedFrom,
          notice: message.notice,
        },
        time,
      )
      if (given && !this.request) {
        this.load()
        this.heard.push(message)
      }
    } else if (!this.request && this.askedFor !== time) {
      // Another day's, or none is held: once a minute at most, whatever the answer
      this.askedFor = time
      this.load()
      this.heard.push(message)
    }
  }

  /** Let go of everything: nobody draws it. */
  stop() {
    this.on = false
    this.current = null
    this.request = null
    this.askedFor = null
    this.heard = []
    this.lost = false
  }

  /** The session answered, with what was heard meanwhile, but for a minute in progress then and over in the answer. */
  private viewOf(answer: Internals): InternalsView {
    const last = answer.minutes.at(-1)?.time ?? -Infinity
    const session = this.heard
      .filter(({ minute, closed }) => closed || minute.time >= last)
      .reduce((session, { minute }) => withMinute(session, minute), scoreSession(answer, this.market))
    return { date: answer.session, session, recordedFrom: answer.recorded_from, notice: answer.notice }
  }

  private show(view: InternalsView, from: number | null) {
    this.current = this.past ? { ...view, at: lastMinute(view.session) } : view
    this.tell(from)
  }

  private tell(from: number | null) {
    for (const listener of [...this.listeners]) listener(from)
  }
}

/** The minute a session over is read at: its last one with a score. */
function lastMinute({ points, close }: ScoreSession): number {
  return (points.findLast(({ score }) => score !== null) ?? points.at(-1))?.time ?? close - MINUTE
}
