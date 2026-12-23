// The page's asking of the companion (spec 57): what the user asks about the
// active chart's ticker, and what wakes it by itself about the tickers the
// charts show and the account holds: the detectors' setups and the
// invalidations of what was taken (spec 70), which useSetups hands in, and the
// holdings' events. Alerts don't. A ticker is
// briefed from its source chart.
// The day's recommendations come back from the backend's journal; the replies
// are in memory. The rules are in companion.ts and companionEvents.ts, the
// limits in the backend.

import { useEffect, useRef, useState } from 'react'
import { alerting, sourceChart, watchedCharts, type ShownChart } from './alerts.ts'
import {
  analyzeBriefing,
  askCompanion,
  fetchCalls,
  fetchCompanionStatus,
  fetchJournal,
  fetchMarketHours,
  markRecommendation,
  premarketBrief,
  reasonOf,
  wakeCompanion,
} from './api.ts'
import {
  accountBriefing,
  analyzeRefusal,
  buildBriefing,
  cardsOf,
  earlierQuestions,
  popupText,
  premarketRefusal,
  replyCard,
  todaysCards,
  withCards,
  withJournal,
  type Card,
  type CompanionCall,
  type CompanionStatus,
  type RecommendationCard,
} from './companion.ts'
import {
  fillWake,
  heldTickers,
  Proximity,
  s4Wakes,
  WakeQueue,
  type Asking,
  type Happened,
} from './companionEvents.ts'
import type { Drawing } from './drawings.ts'
import type { FillMark } from './fillMarks.ts'
import type { ChartConfig } from './layout.ts'
import type { LoadedState } from './loaded.ts'
import type { Hours } from './marketStatus.ts'
import type { TickersData } from './tickerData.ts'
import { dateET } from './time.ts'
import type { AccountMessage, BookSample, Candle, TrailRow } from './types.ts'
import type { ConnectionStatus } from './ws.ts'

// How often what waits is asked
const TICK_MS = 5000
// How long after an execution the account is taken to show it
const FILL_SETTLES_MS = 2000

type Args = {
  // The backend's status as last heard
  status: ConnectionStatus | null
  account: AccountMessage | null
  // The Managed Trails: a stop they move wakes nothing
  trails: readonly TrailRow[]
  // What the layout's charts show and their configs, by their place, and the active one's
  charts: readonly (ShownChart | undefined)[]
  configs: readonly ChartConfig[]
  active: number
  candlesOf: (index: number) => readonly Candle[]
  // The ticker's daily candles a chart has, for the ATR
  dailyOf: (index: number) => readonly Candle[]
  samplesOf: (index: number, symbol: string) => readonly BookSample[] | null
  tickers: TickersData
  loaded: LoadedState
  drawingsOf: Record<string, Drawing[]>
  // Pops up and sounds what is recommended about a holding, as an alert does
  onHolding: (text: string) => void
  // The charts show a replay (spec 64): nothing of it is judged
  replaying: boolean
}

export function useCompanion(args: Args) {
  const { status, charts, configs, active } = args
  // Off each time the app opens, so nothing is spent without asking
  const [on, setOn] = useState(false)
  // When it was switched on (Unix seconds): setups confirmed before wake nothing
  const [since, setSince] = useState<number | null>(null)
  // The ticker the user's request is about
  const [asking, setAsking] = useState<string | null>(null)
  const busy = useRef(false)
  const [error, setError] = useState<string | null>(null)
  // The limit that holds the automatic calls, if one does
  const [paused, setPaused] = useState<string | null>(null)
  const [spent, setSpent] = useState<CompanionStatus | null>(null)
  const [cards, setCards] = useState<Card[]>([])
  const [calls, setCalls] = useState<CompanionCall[]>([])
  const add = (added: Card[]) => {
    setCards((before) => todaysCards(withCards(before, added), Date.now()))
    for (const card of added) {
      const popup = card.kind === 'recommendation' ? popupText(card) : null
      if (popup) args.onHolding(popup)
    }
  }
  // The marks made, so that a read of the journal sent before one is dropped
  const marks = useRef(0)
  // Each minute the journal is read again, for the cards after a reload and
  // what the price did since; yesterday's cards go, with the app left open
  // overnight
  useEffect(() => {
    const read = () => {
      setCards((before) => {
        const today = todaysCards(before, Date.now())
        return today.length === before.length ? before : today
      })
      fetchCalls().then(setCalls, () => {})
      const marked = marks.current
      fetchJournal().then(
        (rows) => {
          if (marks.current === marked) setCards((before) => todaysCards(withJournal(before, rows), Date.now()))
        },
        () => {},
      )
    }
    read()
    const timer = window.setInterval(read, 60_000)
    return () => window.clearInterval(timer)
  }, [])

  const setUseful = (id: string, useful: boolean | null) =>
    setCards((before) =>
      before.map((card) => (card.id === id && card.kind === 'recommendation' ? { ...card, useful } : card)),
    )
  const mark = (card: RecommendationCard, useful: boolean | null) => {
    if (card.journalId === null) return
    marks.current++
    setUseful(card.id, useful)
    markRecommendation(card.journalId, useful).catch((failure: unknown) => {
      setUseful(card.id, card.useful)
      setError(reasonOf(failure))
    })
  }
  useEffect(() => {
    fetchCompanionStatus().then(setSpent, () => {})
  }, [on])
  // Each call ends in an answer or an error: the day's calls are read again then
  useEffect(() => {
    fetchCalls().then(setCalls, () => {})
  }, [spent, error])

  // Replaced when switched off, so what was still on its way goes to the old one
  const queue = useRef(new WakeQueue())
  const [proximity] = useState(() => new Proximity())
  const autoBusy = useRef(false)
  // IB's market hours of the ET date they were asked on. Nothing is asked until
  // they are answered, lest it be a holiday; with none given, the fixed ones are used
  const market = useRef<{ date: string; hours: Hours | null; answered: boolean }>({
    date: '',
    hours: null,
    answered: false,
  })
  const inSession = (now: number) => {
    const date = dateET(new Date(now))
    if (status === 'active' && market.current.date !== date) {
      market.current = { date, hours: null, answered: false }
      fetchMarketHours().then(
        (hours) => {
          market.current = { date, hours, answered: true }
        },
        () => {
          market.current = { date, hours: null, answered: true }
        },
      )
    }
    return market.current.answered && alerting(status, now, market.current.hours)
  }

  // What it looks at by itself: the tickers the charts show live, and those held
  const watching = [...new Set([...watchedCharts(charts).map((chart) => chart.symbol), ...heldTickers(args.account)])]
  const shown = charts[active]?.shownSymbol ?? null
  const symbol = shown !== null && sourceChart(watchedCharts(charts), shown) ? shown : null

  // The ticker's briefing from its source chart; null if no chart shows it live
  const briefingOf = (ticker: string, now: number, options?: Parameters<typeof buildBriefing>[2]) => {
    const source = sourceChart(watchedCharts(charts), ticker)
    if (!source) return null
    const config = configs[source.index]
    return buildBriefing(
      {
        symbol: ticker,
        interval: source.interval,
        candles: args.candlesOf(source.index),
        daily: args.dailyOf(source.index),
        price: args.tickers[ticker]?.spot ?? null,
        orShown: config.indicators.openingRange,
        orMinutes: config.orMinutes,
        profile: args.tickers[ticker]?.profile ?? null,
        metric: config.metric,
        latestSession: charts[source.index]!.latestSession,
        loaded: args.loaded,
        samples: args.samplesOf(source.index, ticker),
        wallOptions: { floor: config.liquidity.wallFloor, minSeconds: config.liquidity.wallSeconds },
        drawings: args.drawingsOf[ticker],
        previous: todaysCards(cards, now),
      },
      now,
      options,
    )
  }

  // Asks what waits, one at a time
  const ask = async (waiting: WakeQueue, asked: Asking) => {
    const now = Date.now()
    const charted = briefingOf(asked.symbol, now)
    // A chart with no candle yet has no price to judge
    if (charted && charted.price === null) return waiting.deferred(asked, now)
    const briefing = charted ?? accountBriefing(asked.symbol, now, todaysCards(cards, now))
    try {
      const answer = await wakeCompanion(briefing, asked.wakes)
      waiting.answered(asked, answer, Date.now())
      setSpent(answer.status)
      setPaused(answer.paused)
      if (answer.retry_in !== null) return
      setError(null)
      const { price, stale, recommendations } = answer
      add(cardsOf(asked.symbol, price, Date.now(), recommendations, { stale, accountOnly: !charted }))
    } catch (failure) {
      waiting.failed(asked, Date.now())
      setError(reasonOf(failure))
    }
  }

  const tick = async () => {
    const now = Date.now()
    if (!on || !inSession(now)) return
    const priceOf = (ticker: string) => args.tickers[ticker]?.spot ?? null
    for (const near of proximity.look(args.account, priceOf, args.trails)) queue.current.add(near, now)
    for (const hour of s4Wakes(args.account, now)) queue.current.add(hour, now)
    if (autoBusy.current) return
    const waiting = queue.current
    const next = waiting.next(heldTickers(args.account), now)
    if (!next) return
    autoBusy.current = true
    try {
      await ask(waiting, next)
    } finally {
      autoBusy.current = false
    }
  }
  // The timer asks with what the page has now, not what it had when set
  const latest = useRef(tick)
  useEffect(() => {
    latest.current = tick
  })
  useEffect(() => {
    if (!on) return
    // Asks for the market's hours ahead of the first tick
    void latest.current()
    const timer = window.setInterval(() => void latest.current(), TICK_MS)
    return () => window.clearInterval(timer)
  }, [on])

  // Off, nothing waits: what happened meanwhile is not asked about when back on
  const turn = (next: boolean) => {
    if (!next) {
      queue.current = new WakeQueue()
      proximity.reset()
      setPaused(null)
    }
    setOn(next)
    setSince(next ? Date.now() / 1000 : null)
  }

  /** What useSetups saw: setups confirmed, taken cards invalidated. */
  const onWakes = (happened: readonly Happened[]) => {
    for (const one of happened) queue.current.add(one, Date.now())
  }

  /** An execution of the account, as its fill mark says. */
  const onFill = (mark: FillMark, executed: number) => {
    const now = Date.now()
    const happened = on && inSession(now) ? fillWake(mark, executed, now) : null
    const waiting = queue.current
    if (happened) window.setTimeout(() => waiting.add(happened, now), FILL_SETTLES_MS)
  }

  // One of the user's requests about the active chart's ticker: refused, or
  // briefed and sent. Says whether it was answered
  const request = async (
    refusalOf: typeof analyzeRefusal,
    options: Parameters<typeof buildBriefing>[2],
    send: (briefing: ReturnType<typeof buildBriefing>, ticker: string) => Promise<[CompanionStatus, Card[]]>,
  ): Promise<boolean> => {
    if (!on || busy.current) return false
    if (args.replaying) {
      setError('Not while replaying')
      return false
    }
    busy.current = true
    setError(null)
    try {
      const hours = await fetchMarketHours().catch(() => null)
      const now = Date.now()
      const briefing = symbol === null ? null : briefingOf(symbol, now, options)
      const refusal = refusalOf({ hasSource: briefing !== null, status, hours, now })
      if (refusal || !briefing || symbol === null) {
        setError(refusal)
        return false
      }
      if (briefing.price === null) {
        setError(`No price of ${symbol} yet`)
        return false
      }
      setAsking(symbol)
      const [answered, added] = await send(briefing, symbol)
      setSpent(answered)
      add(added)
      return true
    } catch (failure) {
      setError(reasonOf(failure))
      return false
    } finally {
      busy.current = false
      setAsking(null)
    }
  }

  const analyzeNow = () =>
    request(analyzeRefusal, undefined, async (briefing, ticker) => {
      const { status, price, stale, recommendations } = await analyzeBriefing(briefing)
      return [status, cardsOf(ticker, price, Date.now(), recommendations, { stale })]
    })

  const premarket = () =>
    request(premarketRefusal, { premarket: true }, async (briefing, ticker) => {
      const { status, price, stale, answer } = await premarketBrief(briefing)
      return [status, [replyCard(ticker, price, Date.now(), 'Pre-market brief', answer, { stale })]]
    })

  const question = (text: string) =>
    request(analyzeRefusal, { wokenBy: 'the user asked a question' }, async (briefing, ticker) => {
      const earlier = earlierQuestions(todaysCards(cards, Date.now()), ticker)
      const { status, price, stale, answer } = await askCompanion(briefing, text, earlier)
      return [status, [replyCard(ticker, price, Date.now(), text, answer, { stale, question: true })]]
    })

  return {
    on,
    setOn: turn,
    symbol,
    watching,
    asking,
    error,
    paused,
    spent,
    cards,
    calls,
    mark,
    analyzeNow,
    premarket,
    question,
    since,
    onWakes,
    onFill,
  }
}
