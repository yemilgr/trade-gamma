import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ApiError,
  fetchCandles,
  fetchDrawings,
  fetchLiquidity,
  fetchProfile,
  fetchProfiles,
  fetchSession,
  fetchSessions,
  reasonOf,
  saveDrawingChange,
} from './api.ts'
import { GexChart, type GexChartHandle } from './chart/GexChart.tsx'
import { gexLevels, type Level } from './chart/levels.ts'
import { ConfirmDialog } from './components/ConfirmDialog.tsx'
import { DrawingToolbar } from './components/DrawingToolbar.tsx'
import { IntervalDialog } from './components/IntervalDialog.tsx'
import { ShortcutsHelp } from './components/ShortcutsHelp.tsx'
import { TickerLauncher } from './components/TickerLauncher.tsx'
import { TopBar } from './components/TopBar.tsx'
import { PopupReport } from './components/useDismiss.ts'
import type { Drawing, Tool } from './drawings.ts'
import { DrawingsQueue, withPending, type Change, type FlushResult } from './drawingsSync.ts'
import { loadInterval, saveInterval, type Interval } from './interval.ts'
import { remember, typedTicker, type Ticker } from './launcher.ts'
import { liquidityNotices } from './liquidityStatus.ts'
import { mergeGroups, mergeSamples, visibleBubbles, type Bubbles } from './liquidity.ts'
import { loadRecents, saveRecents } from './recents.ts'
import { loadGexLayers, saveGexLayers } from './gexLayers.ts'
import { loadIndicatorLayers, saveIndicatorLayers } from './indicatorLayers.ts'
import { NOTHING_DRAWN } from './indicators.ts'
import { loadLayers, saveLayers } from './layers.ts'
import {
  BUBBLES,
  HLINE_TOOL,
  LAUNCHER,
  LIQUIDITY_MAP,
  RESET_VIEW,
  SHORTCUTS_HELP,
  TREND_TOOL,
  TYPED_INTERVAL,
  TYPED_TICKER,
} from './shortcut.ts'
import { candlesEndET, guessLatestSession } from './time.ts'
import type {
  BookSample,
  Candle,
  Group,
  LiquidityMessage,
  Metric,
  Profile,
  ProfileBar,
  ProfileChoice,
  ProfileStrike,
  SpotMessage,
} from './types.ts'
import { hear, useBackendSocket, type ConnectionStatus, type Subscription } from './ws.ts'

// A ticker and interval whose candles loaded, of a past session (a date) or
// of the one in progress (null)
type Loaded = Subscription & { session: string | null; candles: Candle[] }

// The start of the last live candle of a ticker at an interval
type LiveCandle = Subscription & { time: number }

// A ticker whose GEX profile is asked for: a new one each time it's loaded
type ProfileRequest = { symbol: string }

// The last profile request answered, and why it failed if it did
type ProfileOutcome = { request: ProfileRequest; error: string | null }

// What a ticker has recorded, as last listed, and the profiles to choose
// from in the session being viewed (a date)
type Recordings = { symbol: string; session: string; sessions: string[]; profiles: ProfileChoice[] }

// The same empty arrays each render, so the chart's effects don't rerun
const NO_CANDLES: Candle[] = []
const NO_BARS: ProfileBar[] = []
const NO_STRIKES: ProfileStrike[] = []
const NO_LEVELS: Level[] = []
const NO_STRINGS: string[] = []
const NO_GROUPS: Group[] = []
const NO_BUBBLES: Bubbles = { groups: NO_GROUPS, maxVolume: 0 }
const NO_SAMPLES: BookSample[] = []
const NO_DRAWINGS: Drawing[] = []

function loadError(symbol: string, error: unknown): string {
  if (error instanceof ApiError && error.status === 404) {
    return `${symbol}: unknown ticker (not a stock or ETF in IB)`
  }
  return `${symbol}: couldn't load candles (${reasonOf(error)})`
}

function profileError(symbol: string, error: unknown): string {
  if (error instanceof ApiError && error.status === 404) {
    return `${symbol}: no options in IB, no GEX profile`
  }
  if (error instanceof ApiError && error.status === 403) {
    return `${symbol}: the account has no IB market data permissions for this ticker (${reasonOf(error)})`
  }
  return `${symbol}: couldn't load the GEX profile (${reasonOf(error)})`
}

// Whether a key pressed there types in it
function inTextField(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)
  )
}

function App() {
  // The tickers last loaded, kept in the browser
  const [recents, setRecents] = useState(loadRecents)
  // What was asked for, and what the chart shows: the last one that loaded.
  // The page opens with the last ticker loaded in this browser, else SPY, at
  // the interval last chosen in it, else 5m
  const [requested, setRequested] = useState<Subscription>(() => ({
    symbol: recents[0]?.symbol ?? 'SPY',
    interval: loadInterval(),
  }))
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [spotMessage, setSpotMessage] = useState<SpotMessage | null>(null)
  const [liveCandle, setLiveCandle] = useState<LiveCandle | null>(null)
  // The backend's status as last heard (null before it first answers), and
  // how many times it came back able to serve what it couldn't
  const [heard, setHeard] = useState<ConnectionStatus | null>(null)
  const [comebacks, setComebacks] = useState(0)
  // A ticker's profile is worked out once each time it's loaded, not on
  // an interval change; the last one loaded stays while the next loads
  const [profileRequest, setProfileRequest] = useState<ProfileRequest>(() => ({
    symbol: requested.symbol,
  }))
  const [profile, setProfile] = useState<Profile | null>(null)
  const [profileOutcome, setProfileOutcome] = useState<ProfileOutcome | null>(null)
  // The groups of trades heard of a ticker since it was loaded
  const [trades, setTrades] = useState<{ symbol: string; groups: Group[] } | null>(null)
  // The samples of the book heard of a ticker since it was loaded
  const [book, setBook] = useState<{ symbol: string; samples: BookSample[] } | null>(null)
  // What the backend last said of the liquidity of a ticker
  const [liquidity, setLiquidity] = useState<LiquidityMessage | null>(null)
  // The groups and samples recorded of the ticker and session loaded, asked for when
  // either changes, not on an interval change
  const [recorded, setRecorded] = useState<{
    symbol: string
    session: string | null
    groups: Group[]
    samples: BookSample[]
  } | null>(null)
  const [metric, setMetric] = useState<Metric>('VOL')
  // What the GEX draws, kept in the browser
  const [gexLayers, setGexLayers] = useState(loadGexLayers)
  // The liquidity layers and how they're drawn, kept in the browser
  const [layers, setLayers] = useState(loadLayers)
  // The indicators drawn over the candles, kept in the browser
  const [indicatorLayers, setIndicatorLayers] = useState(loadIndicatorLayers)
  // Whether each draws a line over the candles on the chart, and if not,
  // why: the chart says, as it has the live candles too
  const [indicatorStatuses, setIndicatorStatuses] = useState(NOTHING_DRAWN)
  // The latest session to have opened: today's from its open, else the
  // last one's (Friday's on a weekend). A guess until the backend says
  const [latestSession, setLatestSession] = useState(() => guessLatestSession(new Date()))
  // A past session (a date) or the latest (null); and a past profile of it,
  // by its quarter hour, or the latest (null)
  const [session, setSession] = useState<string | null>(null)
  const [profileLabel, setProfileLabel] = useState<string | null>(null)
  const [recordings, setRecordings] = useState<Recordings | null>(null)
  const [recordedFailure, setRecordedFailure] = useState<string | null>(null)
  const chartRef = useRef<GexChartHandle>(null)
  // The ticker last chosen in the launcher (or the one the page opened
  // with), remembered with its name once its candles load
  const chosen = useRef<Ticker>(recents[0] ?? typedTicker('SPY'))
  // What the launcher opened with, null while it's closed
  const [launcher, setLauncher] = useState<string | null>(null)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  // What the interval dialog opened with, null while it's closed
  const [intervalDialog, setIntervalDialog] = useState<string | null>(null)
  // Whether removing all of the ticker's drawings is being asked to confirm
  const [confirmRemoveAll, setConfirmRemoveAll] = useState(false)
  // The drawings of each ticker as last loaded, with each change since: on
  // screen at once, saved in the backend as it can be
  const [drawingsOf, setDrawingsOf] = useState<Record<string, Drawing[]>>({})
  // The ticker whose drawings couldn't be loaded, if the last asked for failed
  const [drawingsFailed, setDrawingsFailed] = useState<string | null>(null)
  // Whether a change hasn't been saved yet, the backend down or failing
  const [drawingsUnsaved, setDrawingsUnsaved] = useState(false)
  const [tool, setTool] = useState<Tool>('cursor')
  const [selectedDrawing, setSelectedDrawing] = useState<string | null>(null)
  // The changes waiting to be saved, sent in order, and the drawings loaded
  // with them laid over
  const [drawingsQueue] = useState(() => new DrawingsQueue(saveDrawingChange, fetchDrawings))
  // How many times the backend came back after being down: what it couldn't
  // take or give of the drawings is asked again, IB up or not
  const [backendBacks, setBackendBacks] = useState(0)
  // How many times the ticker's drawings were asked for again: chosen again,
  // back after failing to load, or with a change the backend refused
  const [drawingsReloads, setDrawingsReloads] = useState(0)
  // How many popups of the top bar (a dropdown, the session's calendar) are
  // open: Escape and Delete are theirs meanwhile. Read by the keys as they
  // come, not as rendered, so a key pressed as one opens finds it open
  const popupsOpen = useRef(0)
  const reportPopup = useCallback((open: boolean) => {
    popupsOpen.current += open ? 1 : -1
  }, [])
  // A dialog open: the page's own keys wait for it to close
  const dialogOpen =
    launcher !== null || shortcutsOpen || intervalDialog !== null || confirmRemoveAll

  useEffect(() => saveRecents(recents), [recents])
  useEffect(() => saveLayers(layers), [layers])
  useEffect(() => saveGexLayers(gexLayers), [gexLayers])
  useEffect(() => saveIndicatorLayers(indicatorLayers), [indicatorLayers])

  // The shortcuts work from anywhere on the page, not as the browser's own:
  // ⌘K (Ctrl+K) opens and closes the launcher, ⌘/ (Ctrl+/) the help, each
  // closing the other and the interval dialog; ⌥R (Alt+R) resets the chart,
  // with no dialog open; and outside a text field (or in a select, which
  // keeps the focus once chosen with the pointer) a letter opens the
  // launcher with it, a digit the interval dialog, closing the help
  useEffect(() => {
    // Neither in a text field nor with a dialog to type in open: the help,
    // with nothing to type in, closes
    const typedOutsideFieldsAndDialogs = (event: KeyboardEvent) =>
      launcher === null &&
      intervalDialog === null &&
      !confirmRemoveAll &&
      !inTextField(event.target)
    const onKey = (event: KeyboardEvent) => {
      if (LAUNCHER.matches(event)) {
        event.preventDefault()
        setShortcutsOpen(false)
        setIntervalDialog(null)
        setConfirmRemoveAll(false)
        setLauncher((query) => (query === null ? '' : null))
      } else if (SHORTCUTS_HELP.matches(event)) {
        event.preventDefault()
        setLauncher(null)
        setIntervalDialog(null)
        setConfirmRemoveAll(false)
        setShortcutsOpen((open) => !open)
      } else if (RESET_VIEW.matches(event)) {
        // Nor does a Mac type ® in the field focused
        event.preventDefault()
        if (!dialogOpen) chartRef.current?.resetView()
      } else if (LIQUIDITY_MAP.matches(event)) {
        // Nor does a Mac type ¬ in the field focused
        event.preventDefault()
        if (!dialogOpen) setLayers((on) => ({ ...on, map: !on.map }))
      } else if (BUBBLES.matches(event)) {
        // Nor does a Mac type ∫ in the field focused
        event.preventDefault()
        if (!dialogOpen) setLayers((on) => ({ ...on, bubbles: !on.bubbles }))
      } else if (TYPED_TICKER.matches(event) && typedOutsideFieldsAndDialogs(event)) {
        event.preventDefault()
        setShortcutsOpen(false)
        setLauncher(event.key)
      } else if (TYPED_INTERVAL.matches(event) && typedOutsideFieldsAndDialogs(event)) {
        event.preventDefault()
        setShortcutsOpen(false)
        setIntervalDialog(event.key)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [launcher, intervalDialog, confirmRemoveAll, dialogOpen])

  useEffect(() => {
    let current = true
    fetchCandles(requested.symbol, requested.interval, session ?? undefined).then(
      (candles) => {
        if (!current) return
        setLoaded({ ...requested, session, candles })
        setError(null)
        // A ticker is recent once its candles load
        const ticker =
          chosen.current.symbol === requested.symbol
            ? chosen.current
            : typedTicker(requested.symbol)
        setRecents((before) => remember(before, ticker))
      },
      (failure: unknown) => {
        if (current) setError(loadError(requested.symbol, failure))
      },
    )
    return () => {
      current = false
    }
  }, [requested, session, comebacks])

  // A ticker's drawings, asked for with its candles (not on an interval,
  // session or profile change), and again once the backend is back if they
  // couldn't be. What still waits to be saved is laid over them, and an
  // answer a save outran is asked again (DrawingsQueue.load)
  const drawingsSymbol = requested.symbol
  useEffect(() => {
    let current = true
    drawingsQueue.load(drawingsSymbol).then(
      (shown) => {
        if (!current) return
        setDrawingsOf((before) => ({ ...before, [drawingsSymbol]: shown }))
        setDrawingsFailed((failed) => (failed === drawingsSymbol ? null : failed))
      },
      () => {
        if (current) setDrawingsFailed(drawingsSymbol)
      },
    )
    return () => {
      current = false
    }
  }, [drawingsQueue, drawingsSymbol, drawingsReloads])

  // How sending what waits went: the notice while something still does, and
  // a change the backend refused for good (dropped) asks the drawings again,
  // so the screen shows what it has. Another sending says for this one
  const flushed = useCallback((result: FlushResult | null) => {
    if (result === null) return
    setDrawingsUnsaved(result.unsaved)
    if (result.refused.length > 0) setDrawingsReloads((count) => count + 1)
  }, [])

  // A change to a ticker's drawings: on screen at once, then saved
  const changeDrawings = useCallback(
    (change: Change) => {
      setDrawingsOf((before) => ({
        ...before,
        [change.symbol]: withPending(before[change.symbol] ?? [], [change], change.symbol),
      }))
      void drawingsQueue.add(change).then(flushed)
    },
    [drawingsQueue, flushed],
  )

  // The backend back, or IB: what waits is sent again
  useEffect(() => {
    if (drawingsQueue.waiting.length > 0) void drawingsQueue.flush().then(flushed)
  }, [backendBacks, comebacks, drawingsQueue, flushed])

  const liquiditySymbol = loaded?.symbol
  const liquiditySession = loaded?.session ?? null
  useEffect(() => {
    if (liquiditySymbol === undefined) return
    let current = true
    fetchLiquidity(liquiditySymbol, liquiditySession ?? undefined).then(
      ({ groups, samples }) => {
        if (current) {
          setRecorded({ symbol: liquiditySymbol, session: liquiditySession, groups, samples })
        }
      },
      // Without the recordings the bubbles are the live ones
      () => {},
    )
    return () => {
      current = false
    }
  }, [liquiditySymbol, liquiditySession, comebacks])

  useEffect(() => {
    let current = true
    fetchProfile(profileRequest.symbol).then(
      (answer) => {
        if (!current) return
        setProfile(answer)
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
  }, [profileRequest])

  // A past session or profile freezes the view: nothing live changes it
  const frozen = session !== null || profileLabel !== null
  // Another ticker asked for whose candles haven't come yet: the chart is
  // cleared rather than showing the last one's
  const loading = error === null && loaded?.symbol !== requested.symbol
  const symbol = loaded?.symbol
  // Each cycle's profile message means a new recording to list
  const [cycles, setCycles] = useState(0)

  // The latest session, asked again each cycle (a new one starts at the
  // open) and when IB is back. While the backend can't say the guess stands
  useEffect(() => {
    if (!symbol) return
    let current = true
    fetchSession(symbol).then(
      (latest) => {
        if (current) setLatestSession(latest)
      },
      () => {},
    )
    return () => {
      current = false
    }
  }, [symbol, cycles, comebacks])

  // What's recorded: listed again each cycle, since a new snapshot is in it
  const viewedSession = session ?? latestSession
  useEffect(() => {
    if (!symbol) return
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
  if (frozen && listed) {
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
        setProfile(answer)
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

  // Messages for another ticker or interval are from before the last change
  const { status, market } = useBackendSocket(loaded, (message) => {
    if (message.type === 'spot') {
      setSpotMessage(message)
    } else if (message.type === 'liquidity') {
      setLiquidity(message)
    } else if (message.type === 'trades') {
      // Only of the ticker loaded in the live view
      if (message.symbol === loaded?.symbol && loaded.session === null) {
        setTrades((before) => ({
          symbol: message.symbol,
          groups: [...(before?.symbol === message.symbol ? before.groups : []), ...message.groups],
        }))
      }
    } else if (message.type === 'book') {
      // Only of the ticker loaded in the live view
      if (message.symbol === loaded?.symbol && loaded.session === null) {
        setBook((before) => ({
          symbol: message.symbol,
          samples: [...(before?.symbol === message.symbol ? before.samples : []), message.sample],
        }))
      }
    } else if (message.type === 'profile') {
      // Each cycle's, during regular hours, unless a past one is shown
      if (message.profile.symbol === loaded?.symbol) {
        setCycles((count) => count + 1)
        if (!frozen) setProfile(message.profile)
      }
    } else if (
      !loading &&
      message.symbol === loaded?.symbol &&
      message.interval === loaded.interval &&
      loaded.session === null
    ) {
      chartRef.current?.updateCandle(message.bar)
      // Only a new candle changes how far they go
      const { symbol, interval } = message
      const time = message.bar.time
      setLiveCandle((last) =>
        last?.symbol === symbol && last.interval === interval && last.time === time
          ? last
          : { symbol, interval, time },
      )
    }
  })
  // IB, or the backend, back: the view is asked for again, to fill the gap
  // between the cache and the live candles, or to load what failed without
  // them. What's on screen stays while it loads
  const next = hear(heard, status, error !== null)
  if (next.heard !== heard) {
    setHeard(next.heard)
    // The drawings need no IB: the backend back is enough, or IB back
    if (heard === 'no-backend') setBackendBacks((count) => count + 1)
    if ((heard === 'no-backend' || next.comesBack) && drawingsFailed !== null) {
      setDrawingsReloads((count) => count + 1)
    }
    if (next.comesBack) {
      setComebacks((count) => count + 1)
      if (!frozen) setProfileRequest({ symbol: profileRequest.symbol })
    }
  }
  // Not over the candles of another session, while theirs load or fail to,
  // nor the last ticker's while the next loads
  const shownProfile =
    !loading &&
    profile &&
    profile.symbol === symbol &&
    loaded?.session === session &&
    (!frozen || profile.snapshot_id === frozenId)
      ? profile
      : null
  // A past profile has its own SPOT
  const spot = frozen
    ? (shownProfile?.spot ?? null)
    : loaded && spotMessage?.symbol === loaded.symbol
      ? spotMessage.price
      : null
  const snapshotAt = frozen && shownProfile ? Date.parse(shownProfile.ts) / 1000 : null
  const bars = shownProfile ? shownProfile.metrics[metric].bars : NO_BARS
  const strikes = shownProfile ? shownProfile.strikes : NO_STRIKES
  // The same array until the levels change, so the chart doesn't redraw its
  // price lines on each spot
  const levels = useMemo(
    () => (shownProfile ? gexLevels(shownProfile, metric, gexLayers) : NO_LEVELS),
    [shownProfile, metric, gexLayers],
  )
  // Named in the GEX menu's switches
  const dtes = shownProfile?.expirations.map((expiration) => expiration.dte) ?? []
  // Marked on the session picker's calendar
  const recordedSessions = ofSymbol ? ofSymbol.sessions : NO_STRINGS
  // The quarter hours after "último", once each
  const profileLabels = listed
    ? [...new Set(listed.slice(1).map((choice) => choice.label))]
    : NO_STRINGS
  // Not about a ticker that failed to load and was left behind
  const profileShown = profileRequest.symbol === requested.symbol
  const profileAnswered = profileOutcome?.request === profileRequest
  const nothingRecorded = frozen && listed !== null && frozenId === null
  const profileFailure = frozen
    ? (recordedFailure ?? (nothingRecorded ? `${symbol}: no recorded profile` : null))
    : profileShown && profileAnswered
      ? profileOutcome.error
      : null
  const profileLoading = frozen
    ? shownProfile === null && profileFailure === null
    : profileShown && !profileAnswered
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
    !loading && loaded && loaded.session === null && liquidity?.symbol === loaded.symbol
      ? liquidityNotices(liquidity)
      : []
  // A chart with no bars says why, rather than looking broken
  const profileNotices = [
    shownProfile?.data_mode === 'frozen' && 'close',
    shownProfile && shownProfile.discarded > 0 && `discarded: ${shownProfile.discarded}`,
    shownProfile && !bars.some((bar) => bar.net !== 0) && `no ${metric} data`,
  ].filter(Boolean)
  // What the chart shows: nothing of the last ticker while the next loads
  const shown = loading ? null : loaded
  // The bubbles: what was recorded of the session, plus in the live view
  // (a past profile of today's included) what has come since
  const recordedGroups =
    shown && recorded?.symbol === shown.symbol && recorded.session === shown.session
      ? recorded.groups
      : NO_GROUPS
  // Likewise the liquidity map, behind the candles: the samples recorded,
  // plus in the live view what has come since
  const recordedSamples =
    shown && recorded?.symbol === shown.symbol && recorded.session === shown.session
      ? recorded.samples
      : NO_SAMPLES
  const liveSamples =
    shown && shown.session === null && book?.symbol === shown.symbol ? book.samples : NO_SAMPLES
  const mergedSamples = useMemo(
    () => mergeSamples(recordedSamples, liveSamples),
    [recordedSamples, liveSamples],
  )
  const samples = layers.map ? mergedSamples : NO_SAMPLES
  const liveGroups =
    shown && shown.session === null && trades?.symbol === shown.symbol ? trades.groups : NO_GROUPS
  // Switched off they aren't drawn, but the groups go on being kept
  const merged = useMemo(
    () => mergeGroups(recordedGroups, liveGroups),
    [recordedGroups, liveGroups],
  )
  const { bubbles: bubblesOn, bubblePercentile, kinds } = layers
  const bubbles = useMemo(
    () =>
      bubblesOn ? visibleBubbles(merged, { percentile: bubblePercentile, kinds }) : NO_BUBBLES,
    [merged, bubblesOn, bubblePercentile, kinds],
  )
  // From the dropdown or the dialog: for the ticker loading, or the one
  // shown if the last asked for failed, and kept for the next page load.
  // The one already asked for asks nothing again
  const applyInterval = (interval: Interval) => {
    saveInterval(interval)
    if (error === null && interval === requested.interval) return
    setRequested({
      symbol: error === null ? requested.symbol : (loaded?.symbol ?? requested.symbol),
      interval,
    })
  }
  // The drawings of the ticker shown: none while it loads, nor until they
  // have loaded, when the tools can't be used (removing all would remove
  // what isn't seen)
  const shownDrawings = shown ? drawingsOf[shown.symbol] : undefined
  const drawingsReady = shownDrawings !== undefined
  const drawingsNotices = [
    shown && !drawingsReady && drawingsFailed === shown.symbol && 'drawings not loaded',
    drawingsUnsaved && 'drawings not saved',
  ]
  const removeSelectedDrawing = useCallback(() => {
    if (!shown || selectedDrawing === null) return
    changeDrawings({ type: 'delete', symbol: shown.symbol, id: selectedDrawing })
    setSelectedDrawing(null)
  }, [shown, selectedDrawing, changeDrawings])

  // The drawing keys, with no dialog open: ⌥H (Alt+H) the horizontal line,
  // ⌥T (Alt+T) the trend line; with no popup open either (Escape closes it
  // and does no more), Escape back to the cursor (a trend line half drawn
  // goes with its tool), or else nothing selected; Delete or Backspace,
  // outside a text field, removes the drawing selected
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const toolKey = HLINE_TOOL.matches(event) ? 'hline' : TREND_TOOL.matches(event) ? 'trend' : null
      if (toolKey) {
        // Nor does a Mac type ˙ or † in the field focused
        event.preventDefault()
        if (!dialogOpen && drawingsReady) setTool(toolKey)
      } else if (dialogOpen || popupsOpen.current > 0 || event.defaultPrevented) {
        // A popup's Escape, closing it, is marked handled (useDismiss): it
        // may close before this hears it
        return
      } else if (event.key === 'Escape') {
        if (tool !== 'cursor') setTool('cursor')
        else setSelectedDrawing(null)
      } else if (
        (event.key === 'Delete' || event.key === 'Backspace') &&
        !inTextField(event.target) &&
        selectedDrawing !== null
      ) {
        event.preventDefault()
        removeSelectedDrawing()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [dialogOpen, drawingsReady, tool, selectedDrawing, removeSelectedDrawing])

  const notice =
    [
      candlesNotice,
      ...(profileLoading ? ['loading GEX profile…'] : profileNotices),
      ...liquidityNoticeList,
      ...drawingsNotices,
    ]
      .filter(Boolean)
      .join(' · ') || null

  return (
    <div className="app">
      {/* Its popups say when they're open */}
      <PopupReport value={reportPopup}>
        <TopBar
          symbol={requested.symbol}
          latestSession={latestSession}
          session={viewedSession}
          recordedSessions={recordedSessions}
          profileLabels={profileLabels}
          profileLabel={profileLabel ?? ''}
          interval={requested.interval}
          metric={metric}
          gexLayers={gexLayers}
          dtes={dtes}
          layers={layers}
          indicatorLayers={indicatorLayers}
          indicatorStatuses={indicatorStatuses}
          error={error ?? profileFailure}
          notice={notice}
          profileTs={shownProfile?.ts ?? null}
          status={status}
          onLauncher={() => setLauncher('')}
          onSession={(date) => {
            const past = date === latestSession ? null : date
            setSession(past)
            setProfileLabel(null)
            setRecordedFailure(null)
            // Back to the latest session's latest profile: the live view
            if (past === null) {
              if (frozen) setProfile(null)
              setProfileRequest({ symbol: requested.symbol })
            }
          }}
          onProfile={(label) => {
            setProfileLabel(label || null)
            setRecordedFailure(null)
            if (!label && session === null) {
              if (frozen) setProfile(null)
              setProfileRequest({ symbol: requested.symbol })
            }
          }}
          onInterval={applyInterval}
          onMetric={setMetric}
          onGexLayers={setGexLayers}
          onLayers={setLayers}
          onIndicatorLayers={setIndicatorLayers}
        />
      </PopupReport>
      {launcher !== null && (
        <TickerLauncher
          initialQuery={launcher}
          recents={recents}
          onClose={() => setLauncher(null)}
          onLoad={(ticker) => {
            // Back to the live view, its profile asked for again even if
            // it's the ticker shown
            const symbol = ticker.symbol
            chosen.current = ticker
            // Another ticker's bubbles start from nothing
            setTrades(null)
            setBook(null)
            setLauncher(null)
            // Another ticker's drawings: none selected, nothing being drawn,
            // and asked for again: none of one seen before (they may have
            // changed since) until they come, the tools disabled meanwhile.
            // The one shown keeps its own, to come back if the next fails
            setTool('cursor')
            setSelectedDrawing(null)
            if (symbol !== loaded?.symbol) {
              setDrawingsOf((before) => {
                const others = { ...before }
                delete others[symbol]
                return others
              })
            }
            setDrawingsFailed(null)
            setDrawingsReloads((count) => count + 1)
            // Not the last one's failure, so the chart says it's loading
            setError(null)
            setRequested({ symbol, interval: requested.interval })
            setProfileRequest({ symbol })
            setSession(null)
            setProfileLabel(null)
            setRecordedFailure(null)
          }}
        />
      )}
      {shortcutsOpen && <ShortcutsHelp onClose={() => setShortcutsOpen(false)} />}
      {intervalDialog !== null && (
        <IntervalDialog
          initialText={intervalDialog}
          onClose={() => setIntervalDialog(null)}
          onApply={(interval) => {
            setIntervalDialog(null)
            applyInterval(interval)
          }}
        />
      )}
      {confirmRemoveAll && shown && (
        <ConfirmDialog
          question={`Remove all drawings of ${shown.symbol}?`}
          confirm="Remove"
          onCancel={() => setConfirmRemoveAll(false)}
          onConfirm={() => {
            setConfirmRemoveAll(false)
            setSelectedDrawing(null)
            setTool('cursor')
            changeDrawings({ type: 'clear', symbol: shown.symbol })
          }}
        />
      )}
      <main className="chart-area">
        <DrawingToolbar
          tool={tool}
          hasDrawings={(shownDrawings?.length ?? 0) > 0}
          disabled={!drawingsReady}
          onTool={setTool}
          onRemoveAll={() => setConfirmRemoveAll(true)}
        />
        <GexChart
          ref={chartRef}
          symbol={shown?.symbol ?? requested.symbol}
          interval={shown?.interval ?? requested.interval}
          candles={shown?.candles ?? NO_CANDLES}
          candleStart={
            market === 'open' && shown?.session === null && Number.isFinite(candlesThrough)
              ? candlesThrough
              : null
          }
          spot={shown ? spot : null}
          snapshotAt={snapshotAt}
          bars={bars}
          metric={metric}
          barsShown={gexLayers.bars}
          strikes={strikes}
          levels={levels}
          bubbles={bubbles}
          samples={samples}
          mapMode={layers.mapMode}
          mapFloor={layers.mapFloor}
          wallFloor={layers.wallFloor}
          wallSeconds={layers.wallSeconds}
          indicatorLayers={indicatorLayers}
          onIndicatorStatuses={setIndicatorStatuses}
          loading={loading}
          drawings={shownDrawings ?? NO_DRAWINGS}
          selectedDrawing={selectedDrawing}
          tool={drawingsReady ? tool : 'cursor'}
          onDrawingCreate={(drawing) => {
            if (!shown) return
            changeDrawings({ type: 'put', symbol: shown.symbol, drawing })
            setTool('cursor')
            setSelectedDrawing(drawing.id)
          }}
          onDrawingSelect={setSelectedDrawing}
          onDrawingChange={(drawing) => {
            if (shown) changeDrawings({ type: 'put', symbol: shown.symbol, drawing })
          }}
        />
      </main>
    </div>
  )
}

export default App
