import { useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from 'react'
import { sameGreeks } from '../contractGreeks.ts'
import {
  ApiError,
  fetchCandles,
  fetchDailyCandles,
  fetchContractCandles,
  fetchEarlierCandles,
  fetchFuture,
  type FutureInfo,
  fetchProfile,
  fetchProfiles,
  fetchSession,
  fetchSessions,
  reasonOf,
} from '../api.ts'
import { GexChart, type GexChartHandle } from '../chart/GexChart.tsx'
import { gexLevels, type Level } from '../chart/levels.ts'
import { marketRead } from '../marketRead.ts'
import { formatNetGex } from '../netGex.ts'
import { contractNotices, contractPrice, drawingKeyOf, entryLevel, foldSpot, type ContractTarget } from '../contractChart.ts'
import { prepend, sameView, viewOf } from '../earlier.ts'
import { futureClosed, isContinuous, rollNotice, rootOf } from '../futures.ts'
import { premarketNotice } from '../premarket.ts'
import type { CrosshairSync } from '../crosshair.ts'
import type { Drawing, Position, Tool } from '../drawings.ts'
import type { Change } from '../drawingsSync.ts'
import { MA_IDS, NOTHING_DRAWN, atrVsExpectedMove, perIndicator, type IndicatorStatuses } from '../indicators.ts'
import type { Interval } from '../interval.ts'
import { typedTicker, type Ticker } from '../launcher.ts'
import { isEmptyChart, type ChartConfig } from '../layout.ts'
import { mergeGroups, mergeSamples, visibleBubbles, type Bubbles } from '../liquidity.ts'
import { liquidityNotices } from '../liquidityStatus.ts'
import type { ChartColorOverrides } from '../chartColors.ts'
import type { FontId } from '../font.ts'
import type { ThemeId } from '../theme.ts'
import { sessionKey, type TickersData, type CandleListeners } from '../tickerData.ts'
import { countUpTo, fold, historyBefore, piecesAt, sessionCandles, snapshotAt as snapshotBy } from '../replay.ts'
import type { ChartReplay } from '../useReplay.ts'
import { candlesEndET, dateET, guessLatestSession } from '../time.ts'
import {
  METRICS,
  type BookSample,
  type Candle,
  type ContractGreeks,
  type Group,
  type Market,
  type Profile,
  type ProfileBar,
  type ProfileChoice,
  type ProfileStrike,
} from '../types.ts'
import type { ConnectionStatus, Subscription } from '../ws.ts'
import type { BracketOnChart } from './PendingBracketBar.tsx'
import type { EntryLegsOnChart } from './EntryLegButtons.tsx'
import type { OpenOnChart } from './PendingOpenBar.tsx'
import { drawnOn } from '../pendingBracket.ts'
import type { ShownFuture } from '../pendingBracket.ts'
import { instrumentOf } from '../pendingOpen.ts'
import type { EnterWith } from '../drawnEntry.ts'
import { linesDrawn, type HeldEntry, type OrderLine, type PendingMove } from '../orderLines.ts'
import type { ProtectKind, ProtectRequest, Protection } from '../protectiveOrders.ts'
import type { PlacedPath } from '../chart/trailPathPrimitive.ts'
import type { TrailRow } from '../types.ts'
import { placePath, trailsShown } from '../trail.ts'
import { entryPosition, entryPositionId, marksOf, placeMarks, withOpened, type FillMark, type PlacedMark } from '../fillMarks.ts'
import { flashesOn, type PnlFlash } from '../pnlFlash.ts'
import { PnlFlashOverlay } from './PnlFlashOverlay.tsx'
import { Legend, type Maximize } from './Legend.tsx'
import { hasLiquidity, isStaleProfile, loadButton, type LoadButton, type LoadedState, type LoadKind } from '../loaded.ts'

// A ticker and interval whose candles loaded, of a past session (a date) or
// of the one in progress (null)
type Loaded = Subscription & {
  session: string | null
  candles: Candle[]
  // Why the backend couldn't bring the pre-market candles (spec 30), null if it could
  premarketError: string | null
}

// A contract (spec 31) at an interval whose candles loaded, or failed to
type ContractLoaded = { conId: number; interval: Interval; candles: Candle[] }
type ContractFailure = { conId: number; interval: Interval; message: string }

// The candles put before one view's (spec 28): kept in the chart that asked,
// for its ticker, interval and session only
type Earlier = {
  symbol: string
  interval: Interval
  session: string | null
  // Whether the pre-market was on when they were loaded: turning it off must not keep its candles
  premarket: boolean
  candles: Candle[]
  // IB has no more history before them
  exhausted: boolean
  // The last request failed: asked again when the view returns to the edge
  failed: boolean
}

// The start of the last live candle of a ticker at an interval
type LiveCandle = Subscription & { time: number }

// A ticker whose live GEX profile is asked for: a new one each time it's loaded
type ProfileRequest = { symbol: string }

// The last profile request answered, and why it failed if it did
type ProfileOutcome = { request: ProfileRequest; error: string | null }

// What a ticker has recorded, as last listed, and the profiles to choose
// from in the session being viewed (a date)
type Recordings = { symbol: string; session: string; sessions: string[]; profiles: ProfileChoice[] }

// What a ticker recorded of its liquidity in a session
export type RecordedLiquidity = { groups: Group[]; samples: BookSample[] }

/**
 * What the top bar shows of a chart, and the app needs of it: what it
 * asked for and what it shows, its view and its profile's.
 */
export type ChartReport = {
  // The ticker and interval asked for: those shown, or those loading
  requested: Subscription
  // Those whose candles loaded, and their session (null: the latest)
  loaded: (Subscription & { session: string | null }) | null
  // The ticker shown: none while another one's candles load
  shownSymbol: string | null
  // What its drawings are saved under: the ticker shown, or `opt:<conId>` for a contract
  drawingKey: string | null
  // Whether the candles last asked for failed to load
  failed: boolean
  // The latest session to have opened, and the one viewed
  latestSession: string
  session: string
  // The sessions with recordings, and the quarter hours of the one viewed
  recordedSessions: string[]
  profileLabels: string[]
  // The profile shown: a quarter hour, or '' for the latest
  profileLabel: string
  // The DTE of each expiration of the profile shown
  dtes: number[]
  indicatorStatuses: IndicatorStatuses
  // Whether it draws its order lines (not on a past session): what App
  // counts as the lines on screen
  linesShown: boolean
  // The past session picked for it, null in the live view
  pastSession: string | null
  // A continuous future's month and tick, null until IB has said (spec 72)
  future: ShownFuture | null
}

// What the top bar and the shortcuts do to the chart
export type ChartViewHandle = {
  /** Load a ticker, in the live view, even the one shown. */
  load: (ticker: Ticker) => void
  /** Show the ticker loading (or shown, if the last asked for failed) at interval. */
  applyInterval: (interval: Interval) => void
  /** Show a session (a date): the latest is the live view. */
  showSession: (session: string) => void
  /** Show a profile of the session viewed, by its quarter hour, or the latest (''). */
  showProfile: (label: string) => void
  /** Back to the view as loaded. */
  resetView: () => void
  /** The candles on the chart, the live ones too. */
  candles: () => readonly Candle[]
  /** The ticker's daily candles up to the session shown, for the ATR; none until loaded or if not needed. */
  daily: () => readonly Candle[]
  /**
   * The book's samples of symbol, recorded plus live, whether or not the map
   * is on; null if it shows another one.
   */
  samples: (symbol: string) => readonly BookSample[] | null
  /** Whether it draws the pending Bracket or Open it was given: not while loading. */
  drawsPending: () => boolean
}

// The same empty arrays each render, so the chart's effects don't rerun
// The longest GEX bar of each metric drawn, `Longest bar $4.1B`: each has a scale of its own
function barScale(metrics: Record<string, readonly { net: number }[]>): string | null {
  const sizes = Object.entries(metrics).flatMap(([metric, bars]) => {
    const largest = Math.max(0, ...bars.map(({ net }) => Math.abs(net)))
    return largest > 0 ? [{ metric, size: formatNetGex(largest).slice(1) }] : []
  })
  if (sizes.length === 0) return null
  return `Longest bar ${sizes.map(({ metric, size }) => (sizes.length > 1 ? `${metric} ${size}` : size)).join(', ')}`
}

// How long "GEX calculated" stays in the legend
const CALCULATED_MS = 5000
// How long a future's roll notice stays on the chart (spec 71)
const ROLL_NOTICE_MS = 60_000

const NO_ORDER_LINES: OrderLine[] = []
const NO_MOVES: readonly PendingMove[] = []
const NO_PLACED_MARKS: readonly PlacedMark[] = []
const NO_PATHS: PlacedPath[] = []
const NO_CANDLES: Candle[] = []
const NO_BUTTONS: LoadButton[] = []
const NO_BARS: ProfileBar[] = []
const NO_STRIKES: ProfileStrike[] = []
const NO_LEVELS: Level[] = []
const NO_STRINGS: string[] = []
const NO_NUMBERS: number[] = []
const NO_GROUPS: Group[] = []
const NO_BUBBLES: Bubbles = { groups: NO_GROUPS, maxVolume: 0 }
const NO_SAMPLES: BookSample[] = []
const NO_DRAWINGS: Drawing[] = []
const NO_INDICATORS = perIndicator(() => false)
// The most candles a replay's step adds one by one; more are drawn anew
const REPLAY_STEP_CANDLES = 3

function loadError(symbol: string, error: unknown): string {
  if (error instanceof ApiError && error.status === 404) {
    return `${symbol}: unknown ticker (not a stock or ETF in IB)`
  }
  return `${symbol}: couldn't load candles (${reasonOf(error)})`
}

function profileError(symbol: string, error: unknown): string | null {
  // Its GEX isn't loaded and nothing is recorded: the button says so
  if (error instanceof ApiError && error.notLoaded) return null
  if (error instanceof ApiError && error.status === 404) {
    return `${symbol}: no options in IB, no GEX profile`
  }
  if (error instanceof ApiError && error.status === 403) {
    return `${symbol}: the account has no IB market data permissions for this ticker (${reasonOf(error)})`
  }
  return `${symbol}: couldn't load the GEX profile (${reasonOf(error)})`
}

type Props = {
  // Its place among the layout's charts, which changes when one before it is closed
  index: number
  // Its ticker and interval to open with, and its layers
  config: ChartConfig
  // The page's theme, the same for every chart
  theme: ThemeId
  // The user's candle and background colors per theme
  chartColors: ChartColorOverrides
  font: FontId
  // The ticker it opens with, with the name and exchange it's remembered by
  initialTicker: Ticker
  // What's of each ticker the charts have, and the live candles' listeners
  tickers: TickersData
  candleListeners: CandleListeners
  // Hands the crosshair under the pointer from chart to chart
  crosshairs: CrosshairSync
  // What each ticker recorded of its liquidity, by sessionKey
  recorded: Record<string, RecordedLiquidity>
  // The drawings of each ticker loaded, and the tickers whose drawings
  // couldn't be
  drawingsOf: Record<string, Drawing[]>
  drawingsFailed: string[]
  status: ConnectionStatus
  market: Market | null
  // The replay (spec 64) every chart shows instead of the session chosen on it; null while not replaying
  replay: ChartReplay | null
  // How many times the backend, or IB, came back: what's shown is asked again
  comebacks: number
  // Whether something besides the chart's own indicators needs the ticker's daily candles (the companion's ATR)
  wantsDaily: boolean
  // The drawing tool on, and the drawing selected
  tool: Tool
  selectedDrawing: string | null
  // Every drawing hidden (kept, only not shown nor touched)
  drawingsHidden: boolean
  // The GEX, liquidity and indicators hidden (their settings kept, only not drawn)
  overlaysHidden: boolean
  // The option it shows instead of its ticker (spec 31), and whether the
  // account no longer holds it: then it keeps its last candles, saying so
  contract: ContractTarget | null
  contractClosed: boolean
  // The orders on that option drawn as lines to drag (spec 32), the move
  // waiting for the account to show it, and what hears a line dropped on a
  // new price or where it can't go
  orderLines: OrderLine[]
  // The average entry price of the stock held on this ticker, drawn as a line
  entry: HeldEntry | null
  orderPending: readonly PendingMove[]
  // Every execution of today's session (spec 33), of which it marks those of what it shows
  fillMarks: readonly FillMark[]
  // The steps of P&L the holdings just reached (spec 81), of which it shows those of what it shows
  pnlFlashes: readonly PnlFlash[]
  // The account's Managed Trails (spec 74), whose paths the chart draws
  trails: readonly TrailRow[]
  // The entries whose position was drawn (or are from before the page): the chart adds the ones it draws
  entriesDone: Set<string>
  onOrderMove: (line: OrderLine, price: number) => void
  onOrderRejected: (line: OrderLine, reason: string) => void
  onOrderCancel: (line: OrderLine) => void
  onOrderResize: (line: OrderLine) => void
  onTrailOpen: (line: OrderLine) => void
  orderCancellable: boolean
  // The protective order armed on this chart (spec 37), if any: only where it
  // draws its order lines. What hears the click that places it, a click where
  // it can't be placed, and Escape
  protect: { kind: ProtectKind; protection: Protection } | null
  onProtect: (request: ProtectRequest) => void
  onProtectRefused: (text: string) => void
  onProtectCancel: () => void
  // The pending Bracket (spec 55) on this chart, if any: drawn once the chart
  // shows its instrument and its order lines
  bracket: BracketOnChart | null
  // The pending Open (spec 67) on this chart, if any, drawn as a Bracket is
  open: OpenOnChart | null
  // The TP and SL of the holding it shows (spec 55), on its entry line
  entryLegs: EntryLegsOnChart | null
  // Whether it takes the whole layout, and what maximizes or restores it;
  // none with one chart
  maximize: Maximize | null
  // Hears what it shows each time that changes, by its index
  onReport: (index: number, report: ChartReport) => void
  // Hears a ticker's candles load at interval
  onLoaded: (index: number, ticker: Ticker, interval: Interval) => void
  // Hears a ticker's live profile, as /api/profile answers it
  onLiveProfile: (profile: Profile) => void
  // The tickers loaded (spec 26) and what loads or lets go of one
  loaded: LoadedState
  onToggleLoaded: (symbol: string, kind: LoadKind, on: boolean) => void
  // Hears a change to a ticker's drawings, a drawing made (then selected)
  // and one selected
  onDrawingChange: (change: Change) => void
  // The drawings whose entry waits at IB, and what hears a position's Enter button (spec 75)
  waitingDrawings: ReadonlySet<string>
  onEnterDrawn: (index: number, symbol: string, drawing: Position, instrument: EnterWith) => void
  onDrawingCreated: (id: string) => void
  onDrawingSelect: (id: string | null) => void
  // The right click menu's "Remove all drawings" (the page asks to confirm)
  onRemoveAllDrawings: () => void
  // The right click menu's "Close chart", by its index; null for the only one
  // Adds a chart to the layout from this one; null with no room
  onAdd: ((index: number) => void) | null
  onClose: ((index: number) => void) | null
  ref?: Ref<ChartViewHandle>
}

/**
 * A chart: its candles, the GEX profile, liquidity, indicators and drawings
 * of its ticker over them, and its legend. It loads its ticker's candles,
 * at its interval and of its session, and shows the data of its ticker
 * the app keeps, which other charts of that ticker share.
 */
export function ChartView({
  index,
  config,
  theme,
  chartColors,
  font,
  initialTicker,
  tickers,
  candleListeners,
  crosshairs,
  recorded,
  drawingsOf,
  drawingsFailed,
  status,
  market,
  replay,
  comebacks,
  wantsDaily,
  drawingsHidden,
  overlaysHidden,
  tool,
  selectedDrawing,
  contract,
  contractClosed,
  orderLines,
  entry,
  orderPending,
  fillMarks,
  pnlFlashes,
  trails,
  entriesDone,
  onOrderMove,
  onOrderRejected,
  onOrderCancel,
  onOrderResize,
  onTrailOpen,
  orderCancellable,
  protect,
  onProtect,
  onProtectRefused,
  onProtectCancel,
  bracket,
  open,
  entryLegs,
  maximize,
  onReport,
  onLoaded,
  onLiveProfile,
  loaded: loadedTickers,
  onToggleLoaded,
  onDrawingChange,
  waitingDrawings,
  onEnterDrawn,
  onDrawingCreated,
  onDrawingSelect,
  onRemoveAllDrawings,
  onAdd,
  onClose,
  ref,
}: Props) {
  // What was asked for, and what the chart shows: the last one that loaded
  const [requested, setRequested] = useState<Subscription>(() => ({
    symbol: config.symbol,
    interval: config.interval,
  }))
  // The ticker's own state; while a contract is shown it is as if it had
  // none: nothing of its GEX, liquidity, indicators or drawings is asked for
  // or drawn
  const [tickerLoaded, setLoaded] = useState<Loaded | null>(null)
  const [tickerError, setError] = useState<string | null>(null)
  // The future's tick and sessions as IB lists them, for the ticker it was asked of
  const [futureInfo, setFutureInfo] = useState<{ symbol: string; info: FutureInfo } | null>(null)
  // The month each future was last seen following, and the roll notice on show (spec 71)
  const monthSeen = useRef(new Map<string, string>())
  const [rollText, setRollText] = useState<string | null>(null)
  // Seconds since the epoch, moved on while a future is shown, for when it is closed
  const [futureClock, setFutureClock] = useState(() => Math.floor(Date.now() / 1000))
  const [contractLoaded, setContractLoaded] = useState<ContractLoaded | null>(null)
  const [contractFailure, setContractFailure] = useState<ContractFailure | null>(null)
  const contractId = contract?.conId ?? null
  const contractName = contract?.name ?? null
  const inContract = contract !== null
  // A continuous future (spec 71): candles, indicators and drawings, but no GEX, liquidity or recordings
  const future = !inContract && isContinuous(requested.symbol)
  // No ticker yet (a chart a bigger layout added): nothing is asked for until one is opened
  const idle = !inContract && isEmptyChart(requested)
  const contractCandles =
    contractId !== null &&
    contractLoaded?.conId === contractId &&
    contractLoaded.interval === requested.interval
      ? contractLoaded
      : null
  const contractError =
    contractId !== null &&
    contractFailure?.conId === contractId &&
    contractFailure.interval === requested.interval
      ? contractFailure.message
      : null
  const loaded = inContract ? null : tickerLoaded
  const error = inContract ? contractError : tickerError
  const [earlierState, setEarlierState] = useState<Earlier | null>(null)
  // The view (see viewKey) an earlier tramo is being loaded for
  const [loadingEarlier, setLoadingEarlier] = useState<string | null>(null)
  const [liveCandle, setLiveCandle] = useState<LiveCandle | null>(null)
  // A ticker's live profile is asked for once each time it's loaded, not on
  // an interval change; the last one stays while the next loads
  const [profileRequest, setProfileRequest] = useState<ProfileRequest>(() => ({
    symbol: config.symbol,
  }))
  const [profileOutcome, setProfileOutcome] = useState<ProfileOutcome | null>(null)
  // The recorded profile of a past session or quarter hour, as last loaded
  const [frozenProfile, setFrozenProfile] = useState<Profile | null>(null)
  // Whether each indicator draws a line over the candles on the chart, and
  // if not, why: the chart says, as it has the live candles too
  const [indicatorStatuses, setIndicatorStatuses] = useState(NOTHING_DRAWN)
  // The latest session to have opened: today's from its open, else the
  // last one's (Friday's on a weekend). A guess until the backend says
  const [latestSession, setLatestSession] = useState(() => guessLatestSession(new Date()))
  // A past session (a date) or the latest (null); and a past profile of it,
  // by its quarter hour, or the latest (null). A replay's session is shown
  // as a past one, today's too, so nothing live reaches it
  const [chosenSession, setSession] = useState<string | null>(null)
  const replaying = replay !== null
  const session = replay ? replay.session : chosenSession
  const [profileLabel, setProfileLabel] = useState<string | null>(null)
  const [recordings, setRecordings] = useState<Recordings | null>(null)
  const [recordedFailure, setRecordedFailure] = useState<string | null>(null)
  // The ticker's daily candles up to the session shown, for the moving averages on the daily source and the ATR
  // levels
  const [daily, setDaily] = useState<{ symbol: string; session: string | null; candles: Candle[] } | null>(null)
  const chartRef = useRef<GexChartHandle>(null)
  // The ticker last chosen in the launcher (or the one the chart opened
  // with), remembered with its name once its candles load
  const chosen = useRef<Ticker>(initialTicker)
  // The index as it is now: a move to another place doesn't load the candles again
  const indexRef = useRef(index)
  useEffect(() => {
    indexRef.current = index
  }, [index])

  useEffect(() => {
    if (inContract || idle) return
    let current = true
    fetchCandles(requested.symbol, requested.interval, session ?? undefined).then(
      ({ candles, premarketError }) => {
        if (!current) return
        setLoaded({ ...requested, session, candles, premarketError })
        setError(null)
        // A ticker is recent once its candles load
        const ticker =
          chosen.current.symbol === requested.symbol
            ? chosen.current
            : typedTicker(requested.symbol)
        onLoaded(indexRef.current, ticker, requested.interval)
      },
      (failure: unknown) => {
        if (current) setError(loadError(requested.symbol, failure))
      },
    )
    return () => {
      current = false
    }
  }, [requested, session, comebacks, onLoaded, inContract, idle])

  // The daily candles the moving averages on the daily source, the ATR levels and the companion's ATR need; not on
  // a 1d chart or a contract's. Asked again on a new ET day, when the bar of the session before is complete
  const needsDaily =
    (MA_IDS.some((id) => config.maSources[id] === 'daily') || config.indicators.atr || wantsDaily) &&
    requested.interval !== '1d' &&
    !inContract &&
    !idle
  const today = dateET(new Date())
  useEffect(() => {
    if (!needsDaily) return
    let current = true
    fetchDailyCandles(requested.symbol, session ?? undefined).then(
      (candles) => {
        if (current) setDaily({ symbol: requested.symbol, session, candles })
      },
      () => {
        // No daily candles: the averages and the ATR say so
        if (current) setDaily({ symbol: requested.symbol, session, candles: [] })
      },
    )
    return () => {
      current = false
    }
  }, [needsDaily, requested.symbol, session, today, comebacks])
  const dailyShown =
    needsDaily && daily?.symbol === requested.symbol && daily.session === session ? daily.candles : NO_CANDLES
  const dailyRef = useRef(dailyShown)
  useEffect(() => {
    dailyRef.current = dailyShown
  }, [dailyShown])

  // A contract's candles (spec 31), by its id, at the chart's interval
  const contractInterval = requested.interval
  useEffect(() => {
    if (contractId === null) return
    let current = true
    fetchContractCandles(contractId, contractInterval).then(
      ({ candles }) => {
        if (!current) return
        setContractLoaded({ conId: contractId, interval: contractInterval, candles })
        setContractFailure(null)
      },
      (failure: unknown) => {
        if (!current) return
        setContractFailure({
          conId: contractId,
          interval: contractInterval,
          message: `${contractName}: couldn't load candles (${reasonOf(failure)})`,
        })
      },
    )
    return () => {
      current = false
    }
    // contractName follows contractId
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contractId, contractInterval, comebacks])

  // The contract's live price, folded into its last candle: there is no
  // candle stream for it
  const foldedRef = useRef<readonly Candle[]>(NO_CANDLES)
  // The last-price label follows each tick through the chart's handle, not
  // state: a render per tick would redraw the whole chart. The ref is what a
  // render of the label reads (`contractPrice`), and is dropped with the contract
  const livePrice = useRef<{ conId: number; price: number } | null>(null)
  useEffect(() => {
    return () => {
      livePrice.current = null
    }
  }, [contractId])
  // The contract's greeks, for the legend's panel; those of another contract aren't shown
  const [greeksOf, setGreeksOf] = useState<{ conId: number; greeks: ContractGreeks } | null>(null)
  useEffect(() => {
    if (contractId === null || replaying) return
    return candleListeners.listenContractGreeks(contractId, (greeks) => {
      setGreeksOf((was) => (was?.conId === contractId && sameGreeks(was.greeks, greeks) ? was : { conId: contractId, greeks }))
    })
  }, [candleListeners, contractId, replaying])
  const contractGreeks = greeksOf !== null && greeksOf.conId === contractId ? greeksOf.greeks : null
  // Set when a live tick opens a candle the state doesn't have, so what is placed by the candles (the fill marks) follows
  const [foldedCandles, setFoldedCandles] = useState<readonly Candle[]>(NO_CANDLES)
  useEffect(() => {
    foldedRef.current = contractCandles?.candles ?? NO_CANDLES
    setFoldedCandles(foldedRef.current)
  }, [contractCandles])
  useEffect(() => {
    if (contractId === null || contractCandles === null || replaying) return
    const interval = contractCandles.interval
    return candleListeners.listenContract(contractId, (price, ts) => {
      livePrice.current = { conId: contractId, price }
      chartRef.current?.updateSpot(price)
      const before = foldedRef.current
      const after = foldSpot(before, price, ts, interval)
      if (after === before) return
      foldedRef.current = after
      if (after.length !== before.length) setFoldedCandles(after)
      const last = after.at(-1)
      if (last) chartRef.current?.updateCandle(last)
    })
  }, [candleListeners, contractId, contractCandles, replaying])

  useEffect(() => {
    if (inContract || future || isEmptyChart(profileRequest)) return
    let current = true
    fetchProfile(profileRequest.symbol).then(
      (answer) => {
        if (!current) return
        onLiveProfile(answer)
        setProfileOutcome({ request: profileRequest, error: null })
      },
      (failure: unknown) => {
        if (!current) return
        const error = profileError(profileRequest.symbol, failure)
        setProfileOutcome({ request: profileRequest, error })
      },
    )
    return () => {
      current = false
    }
  }, [profileRequest, onLiveProfile, inContract, future])

  // The future's sessions again every ten minutes and when IB is back, and the clock every 30 seconds
  useEffect(() => {
    if (!future) return
    let current = true
    let rolled: ReturnType<typeof setTimeout> | undefined
    const ask = () =>
      fetchFuture(requested.symbol).then(
        (info) => {
          if (!current) return
          setFutureInfo({ symbol: requested.symbol, info })
          // The front month changed while the chart was open: it says so once, for a while
          const text = rollNotice(rootOf(requested.symbol), monthSeen.current.get(requested.symbol) ?? null, info.contract_month)
          if (info.contract_month) monthSeen.current.set(requested.symbol, info.contract_month)
          if (text) {
            setRollText(text)
            clearTimeout(rolled)
            rolled = setTimeout(() => setRollText(null), ROLL_NOTICE_MS)
          }
        },
        () => {},
      )
    ask()
    const refresh = setInterval(ask, 60 * 1000)
    const tick = setInterval(() => setFutureClock(Math.floor(Date.now() / 1000)), 30 * 1000)
    return () => {
      current = false
      clearTimeout(rolled)
      clearInterval(refresh)
      clearInterval(tick)
    }
  }, [future, requested.symbol, comebacks])
  const ofFuture = future && futureInfo?.symbol === requested.symbol ? futureInfo.info : null

  // A past session or profile freezes the view: nothing live changes it
  const frozen = session !== null || profileLabel !== null
  // Another ticker asked for whose candles haven't come yet: the chart is
  // cleared rather than showing the last one's
  // A replay shows nothing of the live candles while its session's load
  const loading = inContract
    ? !replaying && error === null && contractCandles === null
    : !idle && error === null && (loaded?.symbol !== requested.symbol || (replaying && loaded?.session !== session))
  const symbol = loaded?.symbol
  const ofTicker = symbol === undefined ? undefined : tickers[symbol]
  // Each cycle's profile message means a new recording to list
  const cycles = ofTicker?.cycles ?? 0

  // A cycle's profile heard now, in the live view, says so for a moment: not
  // the cycles a ticker already had when it was shown
  const [cyclesSeen, setCyclesSeen] = useState({ symbol, cycles })
  const [calculated, setCalculated] = useState(false)
  if (cyclesSeen.symbol !== symbol || cyclesSeen.cycles !== cycles) {
    setCyclesSeen({ symbol, cycles })
    setCalculated(!frozen && cyclesSeen.symbol === symbol && cycles > cyclesSeen.cycles)
  }
  useEffect(() => {
    if (!calculated) return
    const timer = setTimeout(() => setCalculated(false), CALCULATED_MS)
    return () => clearTimeout(timer)
  }, [calculated, cyclesSeen])

  // IB, or the backend, back: the live profile is asked for again, keeping
  // the last one on screen while it loads
  const [comebacksSeen, setComebacksSeen] = useState(comebacks)
  if (comebacks !== comebacksSeen) {
    setComebacksSeen(comebacks)
    if (!frozen) setProfileRequest({ symbol: profileRequest.symbol })
  }

  // The latest session, asked again each cycle (a new one starts at the
  // open) and when IB is back. While the backend can't say the guess stands
  useEffect(() => {
    if (!symbol) return
    let current = true
    fetchSession(symbol).then(
      (latest) => {
        if (current) setLatestSession(latest)
      },
      () => { },
    )
    return () => {
      current = false
    }
  }, [symbol, cycles, comebacks])

  // What's recorded: listed again each cycle, since a new snapshot is in it
  const viewedSession = session ?? latestSession
  useEffect(() => {
    if (!symbol || isContinuous(symbol)) return
    let current = true
    Promise.all([fetchSessions(symbol), fetchProfiles(symbol, viewedSession)]).then(
      ([sessions, profiles]) => {
        if (current) setRecordings({ symbol, session: viewedSession, sessions, profiles })
      },
      (failure: unknown) => {
        if (current) {
          setRecordedFailure(`${symbol}: couldn't load recordings (${reasonOf(failure)})`)
        }
      },
    )
    return () => {
      current = false
    }
  }, [symbol, viewedSession, cycles])

  const ofSymbol = recordings && recordings.symbol === symbol ? recordings : null
  const listed = ofSymbol && ofSymbol.session === viewedSession ? ofSymbol.profiles : null
  let frozenId: number | null = null
  if (frozen && !replaying && listed) {
    const chosen =
      profileLabel === null ? listed[0] : listed.find((choice) => choice.label === profileLabel)
    frozenId = chosen?.id ?? null
  }

  // The recorded profile being viewed
  useEffect(() => {
    if (!symbol || frozenId === null) return
    let current = true
    fetchProfile(symbol, frozenId).then(
      (answer) => {
        if (!current) return
        setFrozenProfile(answer)
        setRecordedFailure(null)
      },
      (failure: unknown) => {
        if (current) setRecordedFailure(profileError(symbol, failure))
      },
    )
    return () => {
      current = false
    }
  }, [symbol, frozenId])

  // Those candles born since it loaded, which the fill marks are placed by too
  const [openedCandles, setOpenedCandles] = useState<{ symbol: string; interval: Interval; candles: readonly Candle[] } | null>(null)
  // The live candles of the ticker and interval shown, in the live view
  const liveSymbol = !loading && loaded?.session === null ? loaded.symbol : null
  const liveInterval = loaded?.interval
  useEffect(() => {
    if (liveSymbol === null || liveInterval === undefined) return
    return candleListeners.listen(liveSymbol, liveInterval, (candle) => {
      chartRef.current?.updateCandle(candle)
      setOpenedCandles((was) => {
        const same = was?.symbol === liveSymbol && was.interval === liveInterval ? was.candles : NO_CANDLES
        if (same.length && candle.time <= same[same.length - 1].time) return was
        return { symbol: liveSymbol, interval: liveInterval, candles: [...same, candle] }
      })
      // Only a new candle changes how far they go
      const time = candle.time
      setLiveCandle((last) =>
        last?.symbol === liveSymbol && last.interval === liveInterval && last.time === time
          ? last
          : { symbol: liveSymbol, interval: liveInterval, time },
      )
    })
  }, [candleListeners, liveSymbol, liveInterval])

  // The replay's profile: the last snapshot recorded by its clock, the one
  // before staying while the next comes
  const replayed = replay && symbol !== undefined && !inContract ? replay.tickers[symbol] : undefined
  const snapshotId = replayed && replay ? (snapshotBy(replayed.snapshots, replay.clock)?.id ?? null) : null
  const [replayProfile, setReplayProfile] = useState<Profile | null>(null)
  // The requests' order: an answer outrun by a later one is dropped
  const asked = useRef(0)
  const answered = useRef(0)
  useEffect(() => {
    if (!symbol || snapshotId === null) return
    const request = ++asked.current
    fetchProfile(symbol, snapshotId).then(
      (answer) => {
        if (request < answered.current) return
        answered.current = request
        setReplayProfile(answer)
      },
      () => {},
    )
  }, [symbol, snapshotId])
  const replayedProfile =
    replay &&
    snapshotId !== null &&
    replayProfile?.symbol === symbol &&
    replayProfile?.session_date === replay.session &&
    Date.parse(replayProfile.ts) / 1000 <= replay.clock
      ? replayProfile
      : null

  // Not over the candles of another session, while theirs load or fail to,
  // nor the last ticker's while the next loads; a past profile, not
  // another one of before
  // The live view doesn't draw an old recording of a ticker whose GEX isn't loaded
  const liveProfile = ofTicker?.profile ?? null
  const candidate = frozen
    ? frozenProfile
    : liveProfile && symbol !== undefined && isStaleProfile(liveProfile, latestSession, loadedTickers, symbol)
      ? null
      : liveProfile
  const shownProfile = replaying
    ? loading
      ? null
      : replayedProfile
    : !loading &&
      candidate &&
      candidate.symbol === symbol &&
      loaded?.session === session &&
      (!frozen || candidate.snapshot_id === frozenId)
      ? candidate
      : null
  const { metric, gex: gexLayers, liquidity: layers, indicators: indicatorLayers, rvolMode, orMinutes, atrPercents, maSources } = config
  // The ATR against the 1st expiration's expected move, while the ATR levels are on and draw
  const atrChip =
    !overlaysHidden && indicatorLayers.atr && indicatorStatuses.atr.drawable
      ? atrVsExpectedMove(indicatorStatuses.atr.value ?? null, shownProfile?.expirations[0]?.expected_move ?? null)
      : null
  // A past profile has its own SPOT
  const liveOrFrozenSpot = frozen ? (shownProfile?.spot ?? null) : (ofTicker?.spot ?? null)
  const snapshotAt = frozen && !replaying && shownProfile ? Date.parse(shownProfile.ts) / 1000 : null
  // The GEX profile is of the day's levels: not drawn on daily candles
  const gexHidden = overlaysHidden || (loaded?.interval ?? requested.interval) === '1d'
  // Nothing of a metric is drawn with both off; the expected move still is
  const metricHidden = gexHidden || gexLayers.metricOff
  const bars = shownProfile && !metricHidden ? shownProfile.metrics[metric].bars : NO_BARS
  const strikes = shownProfile && !gexHidden ? shownProfile.strikes : NO_STRIKES
  const composite = useMemo(
    () =>
      gexLayers.composite && shownProfile && !metricHidden
        ? { VOL: shownProfile.metrics.VOL.bars, OI: shownProfile.metrics.OI.bars }
        : null,
    [gexLayers.composite, shownProfile, metricHidden],
  )
  // The same array until the levels change, so the chart doesn't redraw its
  // price lines on each spot
  const levels = useMemo(
    () => (shownProfile && !gexHidden ? gexLevels(shownProfile, metric, gexLayers) : NO_LEVELS),
    [shownProfile, metric, gexLayers, gexHidden],
  )
  const majors = useMemo(() => levels.filter((level) => level.kind === 'major'), [levels])
  // Named in the GEX menu's switches
  const dtes = useMemo(
    () => shownProfile?.expirations.map((expiration) => expiration.dte) ?? NO_NUMBERS,
    [shownProfile],
  )
  const netGex = shownProfile?.metrics[metric].net_gex ?? null
  // Marked on the session picker's calendar
  const recordedSessions = ofSymbol ? ofSymbol.sessions : NO_STRINGS
  // The quarter hours after "último", once each
  const profileLabels = useMemo(
    () => (listed ? [...new Set(listed.slice(1).map((choice) => choice.label))] : NO_STRINGS),
    [listed],
  )
  // Not about a ticker that failed to load and was left behind
  const profileShown = profileRequest.symbol === requested.symbol
  const profileAnswered = profileOutcome?.request === profileRequest
  const nothingRecorded = frozen && listed !== null && frozenId === null
  const profileFailure = replaying
    ? replayed && replayed.snapshots.length === 0
      ? `${symbol}: no recorded profile`
      : null
    : frozen
    ? (recordedFailure ?? (nothingRecorded ? `${symbol}: no recorded profile` : null))
    : profileShown && profileAnswered
      ? profileOutcome.error
      : null
  const profileLoading = replaying
    ? false
    : frozen
    ? shownProfile === null && profileFailure === null
    : !idle && !future && profileShown && !profileAnswered
  // The last candle on the chart: loaded, or live since
  const lastCandle = loaded?.candles.at(-1)?.time
  const lastLive =
    liveCandle?.symbol === loaded?.symbol && liveCandle?.interval === loaded?.interval
      ? liveCandle?.time
      : undefined
  const candlesThrough = Math.max(lastCandle ?? -Infinity, lastLive ?? -Infinity)
  // Without IB, the live view's candles are the cache's: up to when
  const candlesNotice =
    !loading &&
    loaded &&
    loaded.session === null &&
    !frozen &&
    status === 'ib-disconnected' &&
    Number.isFinite(candlesThrough) &&
    `saved candles · through ${candlesEndET(candlesThrough, loaded.interval)}`
  // Why the live view has no bubbles, if the backend says so
  const liquidityNoticeList =
    !loading && loaded && loaded.session === null ? liquidityNotices(ofTicker?.liquidity ?? null) : []
  // A chart with no bars says why, rather than looking broken
  const profileNotices = [
    shownProfile?.data_mode === 'frozen' && 'close',
    shownProfile && shownProfile.discarded > 0 && `discarded: ${shownProfile.discarded}`,
    // With composite bars, each metric that has none
    ...(shownProfile && !metricHidden ? (composite ? METRICS : [metric]) : []).map(
      (each) => !shownProfile!.metrics[each].bars.some((bar) => bar.net !== 0) && `no ${each} data`,
    ),
  ]
  // Earlier candles only count for the view they were loaded for
  const earlier =
    earlierState && loaded && sameView(earlierState, viewOf(loaded, loaded.candles))
      ? earlierState
      : null
  const loadedCandles = loaded?.candles
  const earlierCandles = earlier?.candles
  const candles = useMemo(
    () =>
      loadedCandles
        ? earlierCandles
          ? prepend(loadedCandles, earlierCandles)
          : loadedCandles
        : NO_CANDLES,
    [loadedCandles, earlierCandles],
  )
  const currentKey = loaded ? `${loaded.symbol}|${loaded.interval}|${loaded.session}` : null
  // What the chart shows: nothing of the last ticker while the next loads
  // Nor, in a replay, anything of another session (its candles that failed to load)
  const shown = loading || (replaying && loaded?.session !== session) ? null : loaded
  // The order lines (spec 34): on a contract, or on a ticker's latest session
  const linesShown = !replaying && linesDrawn(inContract, shown)
  // The held position's average entry, a line and a shade towards its profit:
  // on a ticker, on its latest session only. The same object, and levels,
  // until they change
  const entryPrice = linesShown ? (entry?.price ?? null) : null
  const entryLong = entry?.long ?? true
  const shownEntry = useMemo(
    () => (entryPrice === null ? null : { price: entryPrice, long: entryLong }),
    [entryPrice, entryLong],
  )
  // A contract chart has no other lines
  const chartLevels = useMemo(() => {
    const base = inContract ? NO_LEVELS : levels
    return entryPrice === null ? base : [...base, entryLevel(entryPrice)]
  }, [inContract, levels, entryPrice])
  // The replay's candles (spec 64): the history, then the session's folded
  // from what was known by the clock
  const replaySession = replay && shown ? shown.session : null
  const history = useMemo(
    () => (replaySession === null ? NO_CANDLES : historyBefore(candles, replaySession)),
    [candles, replaySession],
  )
  const starts = useMemo(
    () => (replaySession === null ? NO_NUMBERS : sessionCandles(candles, replaySession).map((candle) => candle.time)),
    [candles, replaySession],
  )
  const clock = replay?.clock ?? 0
  const end = replay?.end ?? 0
  const foldInterval = shown?.interval ?? requested.interval

  // The bubbles: what was recorded of the session, plus in the live view
  // (a past profile of today's included) what has come since
  const recordedOfShown = shown ? recorded[sessionKey(shown.symbol, shown.session)] : undefined
  const recordedGroups = recordedOfShown?.groups ?? NO_GROUPS
  // Likewise the liquidity map, behind the candles: the samples recorded,
  // plus in the live view what has come since
  const recordedSamples = recordedOfShown?.samples ?? NO_SAMPLES
  const liveOfShown = shown && shown.session === null ? tickers[shown.symbol] : undefined
  const liveSamples = liveOfShown?.samples ?? NO_SAMPLES
  // In a replay, only what had been recorded by its clock: a group is of a
  // whole second, over once the clock is past it
  const sortedGroups = useMemo(
    () => (replaying ? [...recordedGroups].sort((a, b) => a.time - b.time) : NO_GROUPS),
    [replaying, recordedGroups],
  )
  const sampleCount = replaying ? countUpTo(recordedSamples, clock, (sample) => sample.time) : 0
  const groupCount = replaying ? countUpTo(sortedGroups, clock - 1, (group) => group.time) : 0
  const knownSamples = useMemo(
    () => (replaying ? recordedSamples.slice(0, sampleCount) : recordedSamples),
    [replaying, recordedSamples, sampleCount],
  )
  const knownGroups = useMemo(
    () => (replaying ? sortedGroups.slice(0, groupCount) : recordedGroups),
    [replaying, sortedGroups, recordedGroups, groupCount],
  )
  const sessionSoFar = useMemo(
    () =>
      replayed ? fold(piecesAt(replayed.minutes, sortedGroups, recordedSamples, clock, end), starts, foldInterval) : NO_CANDLES,
    [replayed, sortedGroups, recordedSamples, clock, end, starts, foldInterval],
  )
  const mergedSamples = useMemo(
    () => mergeSamples(knownSamples, liveSamples),
    [knownSamples, liveSamples],
  )
  const samples = layers.map && !overlaysHidden ? mergedSamples : NO_SAMPLES
  const liveGroups = liveOfShown?.groups ?? NO_GROUPS
  // Switched off they aren't drawn, but the groups go on being kept
  const merged = useMemo(
    () => mergeGroups(knownGroups, liveGroups),
    [knownGroups, liveGroups],
  )
  const { bubbles: bubblesOn, bubblePercentile, kinds } = layers
  const bubbles = useMemo(
    () =>
      bubblesOn && !overlaysHidden ? visibleBubbles(merged, { percentile: bubblePercentile, kinds }) : NO_BUBBLES,
    [merged, bubblesOn, overlaysHidden, bubblePercentile, kinds],
  )
  // The drawings of the ticker shown: none while it loads, nor until they
  // have loaded, when the tools can't be used
  const drawingKey = inContract
    ? loading || contractId === null
      ? null
      : drawingKeyOf({ conId: contractId })
    : (shown?.symbol ?? null)
  const shownDrawings = drawingKey === null ? undefined : drawingsOf[drawingKey]
  const drawingsReady = shownDrawings !== undefined
  const drawingsNotLoaded = drawingKey !== null && !drawingsReady && drawingsFailed.includes(drawingKey)

  const buttonSymbol = shown?.symbol ?? requested.symbol
  const loadButtons = [
    loadButton(loadedTickers, buttonSymbol, 'gex', profileLoading && !frozen),
    ...(hasLiquidity(buttonSymbol)
      ? [loadButton(loadedTickers, buttonSymbol, 'liquidity', false)]
      : []),
  ]
  const notices = [
    replaying && 'replay',
    candlesNotice,
    rollText,
    !loading && premarketNotice(loaded?.premarketError ?? null),
    ofFuture && !replaying && !frozen && futureClosed(ofFuture.sessions, futureClock),
    ...(profileLoading ? ['loading GEX profile…'] : profileNotices),
    ...liquidityNoticeList,
    drawingsNotLoaded && 'drawings not loaded',
    loadingEarlier !== null && loadingEarlier === currentKey && 'loading earlier candles…',
    earlier?.failed && loadingEarlier === null && "couldn't load earlier candles",
    drawingsHidden && drawingsReady && 'drawings hidden',
    overlaysHidden && 'overlays hidden',
  ].filter((notice): notice is string => typeof notice === 'string')
  // A contract chart has no GEX or liquidity to say anything of, but it has drawings
  const shownNotices = inContract
    ? [
        ...(replaying ? ['no replay for option charts'] : []),
        ...contractNotices({ closed: contractClosed }),
        ...notices.filter((notice) => notice === 'drawings not loaded' || notice === 'drawings hidden'),
      ]
    : notices

  // What the top bar shows of it, and the app needs: told on each change
  const loadedSymbol = loaded?.symbol
  const loadedInterval = loaded?.interval
  const loadedSession = loaded?.session
  const shownSymbol = shown?.symbol ?? null
  const failed = error !== null
  const followedMonth = ofFuture?.contract_month
  const futureTick = ofFuture?.min_tick
  const report = useMemo<ChartReport>(
    () => ({
      requested: { symbol: requested.symbol, interval: requested.interval },
      loaded:
        loadedSymbol !== undefined && loadedInterval !== undefined && loadedSession !== undefined
          ? { symbol: loadedSymbol, interval: loadedInterval, session: loadedSession }
          : null,
      shownSymbol,
      drawingKey,
      failed,
      latestSession,
      session: viewedSession,
      recordedSessions,
      profileLabels,
      profileLabel: profileLabel ?? '',
      dtes,
      indicatorStatuses,
      linesShown,
      pastSession: chosenSession,
      future: followedMonth && futureTick ? { month: followedMonth, tick: futureTick } : null,
    }),
    [
      requested.symbol,
      requested.interval,
      loadedSymbol,
      loadedInterval,
      loadedSession,
      shownSymbol,
      drawingKey,
      failed,
      latestSession,
      viewedSession,
      recordedSessions,
      profileLabels,
      profileLabel,
      dtes,
      indicatorStatuses,
      linesShown,
      chosenSession,
      followedMonth,
      futureTick,
    ],
  )
  useEffect(() => onReport(index, report), [index, report, onReport])

  // The view reached the first candle: the tramo before it, one request at a
  // time, not once IB has no more or while the last one is waiting. A tramo
  // for a view no longer shown is dropped
  // keyed by view, so a request left for another view blocks nothing
  const earlierRequest = useRef<string | null>(null)
  const needEarlier = (entering: boolean) => {
    if (loading || !loaded) return
    const { symbol, interval, session } = loaded
    const view = viewOf(loaded, loaded.candles)
    const { premarket } = view
    const key = `${symbol}|${interval}|${session}`
    if (earlierRequest.current === key) return
    if (earlier?.exhausted) return
    // A failed one is asked again only when the view comes back to the edge
    if (earlier?.failed && !entering) return
    const first = candles.at(0)
    if (!first) return
    earlierRequest.current = key
    setLoadingEarlier(key)
    const stillShown = () => viewKey.current === key
    // What of this view was kept already
    const kept = (last: Earlier | null) =>
      last && sameView(last, view)
        ? last.candles
        : []
    const settle = (change: (last: Earlier | null) => Earlier) => {
      if (earlierRequest.current === key) earlierRequest.current = null
      if (!stillShown()) return
      setLoadingEarlier(null)
      setEarlierState(change)
    }
    fetchEarlierCandles(symbol, interval, first.time).then(
      (answer) =>
        settle((last) => ({
          symbol,
          interval,
          session,
          premarket,
          candles: prepend(kept(last), answer.candles),
          exhausted: answer.end,
          // Nothing and no end: IB couldn't be asked (down, or no cache cover)
          failed: answer.candles.length === 0 && !answer.end,
        })),
      () =>
        settle((last) => ({
          symbol,
          interval,
          session,
          premarket,
          candles: kept(last),
          exhausted: false,
          failed: true,
        })),
    )
  }
  // The view (ticker, interval, session) the earlier candles belong to
  const viewKey = useRef<string | null>(null)
  useEffect(() => {
    viewKey.current = currentKey
  }, [currentKey])

  // The crosshair of the chart under the pointer, here too: at its price
  // if it's of the ticker shown, else only its instant. None while it loads
  const crosshairSymbol = useRef<string | null>(null)
  const shownContractName = inContract && !loading ? contractName : null
  const crosshairName = shownContractName ?? shownSymbol
  useEffect(() => {
    crosshairSymbol.current = crosshairName
  }, [crosshairName])
  useEffect(
    () =>
      crosshairs.listen(index, (at) => {
        const symbol = crosshairSymbol.current
        chartRef.current?.showCrosshair(
          at && symbol !== null ? { time: at.time, price: at.symbol === symbol ? at.price : null } : null,
        )
      }),
    [crosshairs, index],
  )

  // Whether it draws a pending Bracket, or the entry's TP and SL, of a holding
  const draws = (of: Parameters<typeof drawnOn>[0]) =>
    drawnOn(of, { conId: contractId, symbol: shown?.symbol ?? null, linesShown })
  const drawnBracket = bracket && !loading && draws(bracket.pending) ? bracket : null
  const drawnOpen = open && !loading && draws(instrumentOf(open.pending)) ? open : null

  useImperativeHandle(ref, () => ({
    load(ticker) {
      // Back to the live view, its profile asked for again even if it's the
      // ticker shown; not the last one's failure, so the chart says it's
      // loading
      chosen.current = ticker
      setError(null)
      setRequested({ symbol: ticker.symbol, interval: requested.interval })
      setProfileRequest({ symbol: ticker.symbol })
      setSession(null)
      setProfileLabel(null)
      setRecordedFailure(null)
    },
    applyInterval(interval) {
      // For the ticker loading, or the one shown if the last asked for
      // failed. The one already asked for asks nothing again
      if (error === null && interval === requested.interval) return
      setRequested({
        symbol: error === null ? requested.symbol : (loaded?.symbol ?? requested.symbol),
        interval,
      })
    },
    showSession(date) {
      const past = date === latestSession ? null : date
      setSession(past)
      setProfileLabel(null)
      setRecordedFailure(null)
      // Back to the latest session's latest profile: the live view
      if (past === null) setProfileRequest({ symbol: requested.symbol })
    },
    showProfile(label) {
      setProfileLabel(label || null)
      setRecordedFailure(null)
      if (!label && session === null) setProfileRequest({ symbol: requested.symbol })
    },
    resetView() {
      chartRef.current?.resetView()
    },
    candles() {
      return chartRef.current?.candles() ?? NO_CANDLES
    },
    daily() {
      return dailyRef.current
    },
    samples(symbol) {
      return shown?.symbol === symbol ? mergedSamples : null
    },
    drawsPending() {
      return drawnBracket !== null || drawnOpen !== null
    },
  }))

  // A replay's clock moves candle by candle as the live stream does, so the
  // view stays put; a new set is drawn only for another view or a jump
  const [replayBase, setReplayBase] = useState<{ key: string | null; candles: Candle[] }>({
    key: null,
    candles: NO_CANDLES,
  })
  const pushed = useRef<{ history: Candle[]; session: Candle[] } | null>(null)
  useEffect(() => {
    if (replaySession === null) {
      pushed.current = null
      return
    }
    const was = pushed.current
    pushed.current = { history, session: sessionSoFar }
    const last = was ? was.session.length - 1 : -1
    const goesOn =
      was !== null &&
      was.history === history &&
      sessionSoFar.length >= was.session.length &&
      sessionSoFar.length - was.session.length <= REPLAY_STEP_CANDLES &&
      (last < 0 || sessionSoFar[last].time === was.session[last].time)
    if (!goesOn) setReplayBase({ key: currentKey, candles: [...history, ...sessionSoFar] })
    else for (const candle of sessionSoFar.slice(Math.max(0, last))) chartRef.current?.updateCandle(candle)
  }, [replaySession, history, sessionSoFar, currentKey])
  const replayCandles = replayBase.key === currentKey ? replayBase.candles : NO_CANDLES
  // Its spot, the close of the last candle by the clock
  const replaySpot = sessionSoFar.at(-1)?.close ?? history.at(-1)?.close ?? null
  const spot = replaying ? (shown ? replaySpot : null) : liveOrFrozenSpot

  // The fill marks (spec 33) on the candles drawn: of the option it shows, else
  // of its ticker's shares, live only (a past session shows none). An option
  // has no replay: none of its candles, which would be the future
  const drawnCandles = replaying
    ? inContract || !shown
      ? NO_CANDLES
      : replayCandles
    : contractCandles
      ? contractCandles.candles
      : shown
        ? candles
        : NO_CANDLES
  const markTicker = shown && shown.session === null ? shown.symbol : null
  const tickerOpened =
    openedCandles && markTicker === openedCandles.symbol && loaded?.interval === openedCandles.interval
      ? openedCandles.candles
      : NO_CANDLES
  const placedMarks = useMemo(() => {
    if (!config.fillMarks || replaying) return NO_PLACED_MARKS
    if (contractId === null && markTicker === null) return NO_PLACED_MARKS
    const target = contractId !== null ? ({ kind: 'contract', conId: contractId } as const) : ({ kind: 'ticker', symbol: markTicker! } as const)
    const under = contractId !== null && contractCandles ? foldedCandles : withOpened(drawnCandles, tickerOpened)
    return placeMarks(marksOf(fillMarks, target), under)
  }, [config.fillMarks, replaying, fillMarks, contractId, markTicker, drawnCandles, contractCandles, foldedCandles, tickerOpened])
  // The trails' paths, where the order lines are drawn
  const trailPaths = useMemo(() => {
    if (!linesShown || !shown) return NO_PATHS
    const on = contractId !== null ? { conId: contractId } : null
    const candlesDrawn = contractId !== null && contractCandles ? foldedCandles : drawnCandles
    return trailsShown(trails, on, shown.symbol).map((trail) => ({ points: placePath(trail.path, candlesDrawn) }))
  }, [linesShown, shown, trails, contractId, contractCandles, foldedCandles, drawnCandles])
  // The position of each entry of this ticker (its shares, or an option's, which has it as underlying)
  // drawn once on its live chart, where the order was filled; a drawing the user deletes stays deleted
  useEffect(() => {
    if (markTicker === null || inContract || !drawingsReady || !loaded || loaded.interval === '1d') return
    for (const mark of fillMarks) {
      if (!mark.opens || mark.symbol !== markTicker || entriesDone.has(mark.id)) continue
      const position = entryPosition(mark, candles, loaded.interval)
      if (position === null) continue
      entriesDone.add(mark.id)
      if (!shownDrawings.some((drawing) => drawing.id === entryPositionId(mark)))
        onDrawingChange({ type: 'put', symbol: markTicker, drawing: position })
    }
  }, [fillMarks, entriesDone, markTicker, inContract, drawingsReady, loaded, candles, shownDrawings, onDrawingChange])
  const chartIndicators = overlaysHidden || inContract ? NO_INDICATORS : indicatorLayers

  return (
    <div className="chart-view">
      <GexChart
        ref={chartRef}
        symbol={contractName ?? shown?.symbol ?? requested.symbol}
        interval={shown?.interval ?? requested.interval}
        priceDecimals={ofFuture?.decimals}
        candles={drawnCandles}
        candleStart={
          market === 'open' && shown?.session === null && Number.isFinite(candlesThrough)
            ? candlesThrough
            : null
        }
        spot={
          inContract
            ? replaying
              ? null
              : contractPrice(null, contractId, contractCandles?.candles ?? NO_CANDLES)
            : shown
              ? spot
              : null
        }
        snapshotAt={snapshotAt}
        bars={bars}
        metric={metric}
        composite={composite}
        barsShown={gexLayers.bars && !gexHidden && !inContract}
        strikes={strikes}
        levels={chartLevels}
        entry={shownEntry}
        bubbles={bubbles}
        samples={samples}
        theme={theme}
        chartColors={chartColors}
        font={font}
        mapMode={layers.mapMode}
        mapFloor={layers.mapFloor}
        wallFloor={layers.wallFloor}
        wallSeconds={layers.wallSeconds}
        indicatorLayers={chartIndicators}
        rvolMode={rvolMode}
        orMinutes={orMinutes}
        atrPercents={atrPercents}
        maSources={maSources}
        dailyCandles={dailyShown}
        onIndicatorStatuses={setIndicatorStatuses}
        loading={loading}
        idle={idle}
        drawings={drawingsHidden ? NO_DRAWINGS : (shownDrawings ?? NO_DRAWINGS)}
        selectedDrawing={drawingsHidden ? null : selectedDrawing}
        tool={drawingsReady ? tool : 'cursor'}
        onDrawingCreate={(drawing) => {
          if (drawingKey === null) return
          onDrawingChange({ type: 'put', symbol: drawingKey, drawing })
          onDrawingCreated(drawing.id)
        }}
        canDraw={drawingKey !== null && drawingsReady && !drawingsHidden}
        onDrawingSelect={onDrawingSelect}
        waitingDrawings={waitingDrawings}
        // Entered only from a ticker's live chart: not a replay, a past session or profile, nor a contract's
        enterOn={
          replaying || chosenSession !== null || profileLabel !== null || inContract || loading ? null : (shown?.symbol ?? null)
        }
        onEnterDrawn={(drawing, instrument) => {
          if (shown?.symbol) onEnterDrawn(index, shown.symbol, drawing, instrument)
        }}
        onDrawingChange={(drawing) => {
          if (drawingKey !== null) onDrawingChange({ type: 'put', symbol: drawingKey, drawing })
        }}
        onDrawingRemove={(id) => {
          if (drawingKey === null) return
          onDrawingChange({ type: 'delete', symbol: drawingKey, id })
          onDrawingSelect(null)
        }}
        onRemoveAllDrawings={onRemoveAllDrawings}
        onAddChart={onAdd && (() => onAdd(index))}
        onCloseChart={onClose && (() => onClose(index))}
        onNeedEarlier={needEarlier}
        orderLines={linesShown ? orderLines : NO_ORDER_LINES}
        livePrice={inContract ? null : (ofTicker?.spot ?? null)}
        orderPending={linesShown ? orderPending : NO_MOVES}
        fillMarks={placedMarks}
        trailPaths={trailPaths}
        onOrderMove={onOrderMove}
        onOrderRejected={onOrderRejected}
        onOrderCancel={onOrderCancel}
        onOrderResize={onOrderResize}
        onTrailOpen={onTrailOpen}
        orderCancellable={linesShown && orderCancellable}
        protect={linesShown ? protect : null}
        onProtect={onProtect}
        onProtectRefused={onProtectRefused}
        onProtectCancel={onProtectCancel}
        bracket={drawnBracket}
        open={drawnOpen}
        entryLegs={
          entryLegs &&
          !loading &&
          shownEntry &&
          draws({
            id: entryLegs.position.id,
            // A future's chart is its continuous future's
            symbol:
              entryLegs.position.sec_type === 'FUT'
                ? (entryLegs.position.underlying ?? entryLegs.position.symbol)
                : entryLegs.position.symbol,
            option: entryLegs.position.sec_type === 'OPT',
          })
            ? entryLegs
            : null
        }
        onCrosshair={(at) => {
          crosshairs.publish(index, at && crosshairName !== null ? { ...at, symbol: crosshairName } : null)
        }}
      />
      <Legend
        staleProfile={
          shownProfile !== null &&
          !replaying &&
          chosenSession === null &&
          profileLabel === null &&
          dateET(new Date(shownProfile.ts)) < dateET(new Date())
        }
        read={inContract || metricHidden ? null : marketRead(spot, majors)}
        barScale={inContract || metricHidden || !gexLayers.bars ? null : barScale(composite ?? { [metric]: bars })}
        symbol={contractName ?? shown?.symbol ?? requested.symbol}
        interval={shown?.interval ?? requested.interval}
        profileTs={shownProfile?.ts ?? null}
        error={inContract ? error : (error ?? profileFailure)}
        notices={shownNotices}
        calculated={calculated ? cycles : null}
        loadButtons={inContract || idle || replaying || future ? NO_BUTTONS : loadButtons}
        onLoadButton={(button) => onToggleLoaded(buttonSymbol, button.kind, !button.on)}
        atrChip={inContract ? null : atrChip}
        netGex={inContract || metricHidden ? null : netGex}
        netGexMetric={composite ? metric : null}
        maximize={maximize}
        greeks={inContract && !replaying ? contractGreeks : undefined}
      />
      {!replaying && <PnlFlashOverlay flashes={flashesOn(pnlFlashes, contract, shown?.symbol ?? '')} />}
    </div>
  )
}
