// The market internals of the past sessions on the charts (spec 65), each
// loaded and scored once for every chart that shows it. Nothing live gets
// here. Pure but for the request it's given.

import type { MisMarket } from './internals.ts'
import { InternalsFeed, type InternalsSource } from './internalsFeed.ts'
import type { Internals } from './types.ts'

export class PastInternals {
  private readonly fetch: (date: string) => Promise<Internals>
  private readonly feeds = new Map<string, InternalsFeed>()
  // The sessions held, or on their way, each with the token it was asked for with
  private readonly asked = new Map<string, string>()
  private readonly now: (() => number) | undefined
  private market: MisMarket = 'NYSE'

  constructor(fetch: (date: string) => Promise<Internals>, now?: () => number) {
    this.fetch = fetch
    this.now = now
  }

  /** The session of a date, always the same source: empty until it's shown and loads. */
  of(date: string): InternalsSource {
    return this.feedOf(date)
  }

  /** Score market's, the sessions held too. */
  setMarket(market: MisMarket) {
    this.market = market
    for (const feed of this.feeds.values()) feed.setMarket(market)
  }

  /**
   * The sessions the charts show now: one new among them is asked for, all of
   * them again once token changes, and those gone are let go of.
   */
  show(dates: readonly string[], token: string) {
    for (const date of [...this.asked.keys()]) {
      if (dates.includes(date)) continue
      this.asked.delete(date)
      this.feedOf(date).stop()
    }
    for (const date of dates) {
      if (this.asked.get(date) === token) continue
      this.asked.set(date, token)
      this.feedOf(date).load()
    }
  }

  /** One look at the clock: ask again for those that failed, or that IB left with something missing. */
  look() {
    for (const date of this.asked.keys()) this.feedOf(date).look()
  }

  private feedOf(date: string): InternalsFeed {
    let feed = this.feeds.get(date)
    if (!feed) {
      feed = new InternalsFeed(() => this.fetch(date), true, this.now)
      feed.setMarket(this.market)
      this.feeds.set(date, feed)
    }
    return feed
  }
}
