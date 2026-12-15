import { useEffect, useState } from 'react'
import { fetchInternals } from './api.ts'
import type { MisMarket } from './internals.ts'
import { InternalsFeed } from './internalsFeed.ts'

/**
 * The market internals of the live view (spec 65), one for the page: the
 * session in progress, scored for market, which every chart with the MIS on
 * draws. It's asked for once wanted (some chart draws it), again each time
 * token changes (the backend, or IB, back: what was missed isn't sent again),
 * and let go of once it isn't. The page hands it each `internals` message. It
 * never changes, nor re-renders the page: who draws it subscribes to it.
 */
export function useInternals(wanted: boolean, market: MisMarket, token: string): InternalsFeed {
  const [feed] = useState(() => new InternalsFeed(fetchInternals))
  useEffect(() => feed.setMarket(market), [feed, market])
  useEffect(() => {
    if (wanted) feed.load()
  }, [feed, wanted, token])
  useEffect(() => {
    if (wanted) return () => feed.stop()
  }, [feed, wanted])
  return feed
}
