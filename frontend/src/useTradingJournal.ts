// The trading journal (spec 77): the account's trades, asked for at the start,
// when the backend says one changed and when it is back, and their setups saved.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { fetchTradingJournal, reasonOf, saveTradeSetup } from './api.ts'
import { uncheckedTrades, type JournalTrade, type TradeSetup, type TradingJournal } from './tradeJournal.ts'

// How long the detectors must say the same of a trade before it is saved: as the
// page loads, or just after an entry, not all they look at has come
const SETTLED_MS = 15_000

export type JournalState = {
  // null until the first answer
  journal: TradingJournal | null
  error: string | null
  // Those of today whose setup the detectors are to look for
  unchecked: JournalTrade[]
  // The backend said a trade changed
  refresh: () => void
  choose: (id: string, setup: TradeSetup) => void
  // What the detectors say of one, each time they look
  detected: (id: string, setup: TradeSetup) => void
}

/** `revision` changes when the backend or IB is back: the page may have missed something. */
export function useTradingJournal(revision: string): JournalState {
  const [journal, setJournal] = useState<TradingJournal | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [changes, setChanges] = useState(0)
  // What the detectors last said of each trade, since when, and whether it was saved
  const said = useRef(new Map<string, { setup: TradeSetup; since: number; saved: boolean }>())

  useEffect(() => {
    let current = true
    fetchTradingJournal().then(
      (answer) => {
        if (!current) return
        setJournal(answer)
        setError(null)
      },
      (failure) => current && setError(reasonOf(failure)),
    )
    return () => {
      current = false
    }
  }, [revision, changes])

  const refresh = useCallback(() => setChanges((n) => n + 1), [])
  // The backend tells every page once it is saved, which asks for the trades again
  const choose = useCallback((id: string, setup: TradeSetup) => {
    saveTradeSetup(id, setup).catch((failure) => setError(reasonOf(failure)))
  }, [])
  const detected = useCallback((id: string, setup: TradeSetup) => {
    const last = said.current.get(id)
    if (last?.setup !== setup) {
      said.current.set(id, { setup, since: Date.now(), saved: false })
    } else if (!last.saved && Date.now() - last.since >= SETTLED_MS) {
      last.saved = true
      // Not saved: said again from now
      saveTradeSetup(id, setup, true).catch(() => said.current.delete(id))
    }
  }, [])

  const unchecked = useMemo(() => uncheckedTrades(journal?.trades ?? [], new Date()), [journal])
  return { journal, error, unchecked, refresh, choose, detected }
}
