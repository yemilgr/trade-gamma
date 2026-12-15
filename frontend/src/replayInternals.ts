// The market internals of a replay (spec 65, spec 64): those of its session,
// already scored, up to its clock. Pure. Times are Unix seconds.

import type { InternalsListener, InternalsSource, InternalsView } from './internalsFeed.ts'
import { MINUTE, countUpTo } from './replay.ts'

/** What was known at the replay's clock: the minutes of its session that had ended by then. */
export class ReplayInternals implements InternalsSource {
  private readonly listeners = new Set<InternalsListener>()
  // The whole session, null with no replay
  private source: InternalsSource | null = null
  private unfollow: () => void = () => {}
  // The minute the clock is in, 0 until it's known
  private minute = 0
  private current: InternalsView | null = null

  // Whether who listens was told that it can't be loaded
  private toldFailed = false

  readonly view = () => this.current

  readonly failed = () => this.current === null && (this.source?.failed() ?? false)

  readonly subscribe = (listener: InternalsListener) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /**
   * Where the replay is: at clock, 0 until it's known, in the session of
   * source, null with no replay. What's shown changes only as a minute ends.
   */
  show(source: InternalsSource | null, clock: number) {
    const minute = Math.floor(clock / MINUTE) * MINUTE
    const before = this.minute
    const another = source !== this.source
    if (!another && minute === before) return
    this.minute = minute
    if (another) {
      this.unfollow()
      this.source = source
      // Loaded, or scored for another market
      this.unfollow = source?.subscribe(() => this.cut(null)) ?? (() => {})
    }
    // The minute that was in progress is the first that may have ended
    this.cut(!another && before > 0 && minute > before ? before : null)
  }

  /** Cut the session at the clock, and tell who draws it what changed. */
  private cut(from: number | null) {
    const whole = this.minute > 0 ? this.source?.view() : null
    const before = this.current
    this.current = whole ? this.upToClock(whole) : null
    const failed = this.failed()
    if (this.current === before && failed === this.toldFailed) return
    this.toldFailed = failed
    for (const listener of [...this.listeners]) listener(from)
  }

  private upToClock({ session, recordedFrom, ...rest }: InternalsView): InternalsView {
    const ended = this.minute - MINUTE
    const { points, open, close } = session
    return {
      ...rest,
      session: { ...session, points: points.slice(0, countUpTo(points, ended, (point) => point.time)) },
      recordedFrom: recordedFrom !== null && recordedFrom <= ended ? recordedFrom : null,
      // In its first minute, none has ended yet
      at: Math.min(close - MINUTE, Math.max(open, ended)),
    }
  }
}
