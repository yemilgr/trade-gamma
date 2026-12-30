// What the journal's performance curve (spec 82) asks the backend for: the
// capital the user entered, and the indexes' closes. Asked for again whenever
// the journal changes: a trade closed, or the capital saved in any page.

import { useCallback, useEffect, useState } from 'react'
import { fetchDailyCandles, fetchEarlierCandles, fetchJournalCapital, reasonOf } from './api.ts'
import { closesOf, type Close, type IndexId, type JournalCapital } from './performanceCurve.ts'
import type { TradingJournal } from './tradeJournal.ts'

export type IndexCloses = { closes: Close[] | null; failed: boolean }

/** `capital` is null until the backend answers. */
export function useJournalCapital(journal: TradingJournal) {
  const [capital, setCapital] = useState<JournalCapital | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tries, setTries] = useState(0)
  useEffect(() => {
    let current = true
    fetchJournalCapital().then(
      (answer) => {
        if (!current) return
        setCapital(answer)
        setError(null)
      },
      (failure) => current && setError(reasonOf(failure)),
    )
    return () => {
      current = false
    }
  }, [journal, tries])
  return { capital, error, retry: useCallback(() => setTries((n) => n + 1), []) }
}

// Back to one before a date, or as far as IB has them
async function fetchCloses(symbol: string, first: string): Promise<Close[]> {
  let closes = closesOf(await fetchDailyCandles(symbol))
  let start: number | null = null
  while (closes.length && closes[0].date >= first) {
    start ??= Date.parse(`${closes[0].date}T17:00:00Z`) / 1000
    const { candles } = await fetchEarlierCandles(symbol, '1d', start)
    const earlier = closesOf(candles).filter(({ date }) => date < closes[0].date)
    if (!earlier.length) break
    closes = [...earlier, ...closes]
    start = candles[0].time
  }
  return closes
}

/** An index's daily closes from before a date (ET), none asked for with null. */
export function useIndexCloses(id: IndexId, first: string | null, journal: TradingJournal) {
  const [state, setState] = useState<IndexCloses>({ closes: null, failed: false })
  const [tries, setTries] = useState(0)
  useEffect(() => {
    if (first === null) return
    let current = true
    fetchCloses(id, first).then(
      (closes) => current && setState({ closes, failed: !closes.some(({ date }) => date < first) }),
      // What was drawn stays, a trade closed or not
      () => current && setState(({ closes }) => ({ closes, failed: true })),
    )
    return () => {
      current = false
    }
  }, [id, first, journal, tries])
  return { ...state, retry: useCallback(() => setTries((n) => n + 1), []) }
}
