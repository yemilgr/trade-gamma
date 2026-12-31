import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import {
  breakEvenDisabled,
  heldPosition,
  instrumentName,
  limitsOf,
  loadDrawer,
  positionTarget,
  saveDrawer,
  type PositionAction,
  type RowTarget,
  type TradingLimits,
  oldMonthNotices,
} from './account.ts'
import { loadPositionTabs, savePositionTabs } from './positionTabs.ts'
import { loadAlertPrefs, saveAlertPrefs, type AlertPrefs } from './alerts.ts'
import { notifyIfAway } from './notification.ts'
import { futureOpenRefusal, isContinuous } from './futures.ts'
import { useAlerts } from './useAlerts.ts'
import { useCompanion } from './useCompanion.ts'
import { useReplay } from './useReplay.ts'
import { useSetups } from './useSetups.ts'
import { useTradingJournal } from './useTradingJournal.ts'
import { useInternals } from './useInternals.ts'
import { loadMisPrefs, panelSession, saveMisPrefs } from './mis.ts'
import { ReplayBar } from './components/ReplayBar.tsx'
import { MINUTE } from './replay.ts'
import { loadCompanionPanel, saveCompanionPanel } from './companion.ts'
import { CompanionPanel } from './components/CompanionPanel.tsx'
import { PlaybookDialog } from './components/PlaybookDialog.tsx'
import { useAlertSound } from './useAlertSound.ts'
import { loadPnlFlashPrefs, savePnlFlashPrefs, type PnlFlashPrefs } from './pnlFlash.ts'
import { usePnlFlash } from './usePnlFlash.ts'
import { toneSeconds } from './alertSound.ts'
import { installedVoices, speakAlert } from './speech.ts'
import { contractOfChart, drawingKeyOf, positionClosed, type ContractTarget } from './contractChart.ts'
import {
  changeOrderPrice,
  clearLogs,
  fetchBracket,
  fetchDrawings,
  fetchProtect,
  fetchTrail,
  placeTrail,
  editTrail,
  cancelOrder,
  fetchFillMarks,
  fetchLiquidity,
  fetchSettings,
  fetchWatchlist,
  placeBracket,
  placeOpen,
  previewOpen,
  protect as protectOrder,
  putSettings,
  reasonOf,
  reconnectIb,
  saveDrawingChange,
  saveWatchlistChange,
  sentReasonOf,
  setLoaded,
} from './api.ts'
import { loadedOf, NOTHING_LOADED, type LoadedState, type LoadKind, isLoaded } from './loaded.ts'
import { isStale, type Quote } from './quotes.ts'
import { WatchlistSidebar } from './components/WatchlistSidebar.tsx'
import { LogsPanel } from './components/LogsPanel.tsx'
import { JournalDialog } from './components/JournalDialog.tsx'
import { MarketPanel } from './components/MarketPanel.tsx'
import { loadLogs, receiveLogs, saveLogs, type LogEntry } from './logs.ts'
import {
  loadSidebar,
  saveSidebar,
  WatchlistQueue,
  withPending as withWatchlistPending,
  withoutRefusedAdds,
  addOutcome,
  type WatchlistChange,
  type WatchlistFlush,
} from './watchlist.ts'
import { AccountDrawer } from './components/AccountDrawer.tsx'
import {
  ChartView,
  type ChartReport,
  type ChartViewHandle,
  type RecordedLiquidity,
} from './components/ChartView.tsx'
import {
  moveQuestion,
  orderIdOf,
  orderLines as orderLinesOf,
  cancelNeedsAsk,
  cancelRowsOf,
  cancellable,
  shownLinesOf,
  heldEntry,
  tickerLinesBySymbol,
  rejectionNotice,
  settle,
  withMove,
  withoutMove,
  type OrderLine,
  type PendingMove,
} from './orderLines.ts'
import { ConfirmDialog } from './components/ConfirmDialog.tsx'
import { CancelOrderDialog } from './components/CancelOrderDialog.tsx'
import { QuantityDialog } from './components/QuantityDialog.tsx'
import { resizeOf } from './orderQuantity.ts'
import { OpenDialog } from './components/OpenDialog.tsx'
import { livePrice, opensFromKey, quoteIsOf, sideOf, type DrawnPrices, type EntryQuote, type OpenKind } from './openOrder.ts'
import {
  disarmOpen,
  discardOpen,
  dragLeg as dragOpenLeg,
  instrumentOf,
  legAt,
  addLeg as addOpenLeg,
  newPendingOpen,
  openBar,
  openFailureNotice,
  openTicketOf,
  optionTicketOf,
  optionWatch,
  sentDistances,
  withChainQuotes,
  pollPreview,
  previewFailed,
  previewWanted,
  setQuantity,
  quoteAfterStart,
  removeLeg as removeOpenLeg,
  sendFailed as openSendFailed,
  settlePlacedOpen,
  transmit as transmitOpen,
  withPreview,
  type PendingOpen,
  type PlacedOpen,
} from './pendingOpen.ts'
import { drawnFollows, drawnPricesOf, waitingDrawings, type EnterWith } from './drawnEntry.ts'
import type { OpenOnChart } from './components/PendingOpenBar.tsx'
import { DrawingToolbar } from './components/DrawingToolbar.tsx'
import { IntervalDialog } from './components/IntervalDialog.tsx'
import { LayoutGrid } from './components/LayoutGrid.tsx'
import type { ReconnectState } from './components/StatusBadge.tsx'
import { SettingsDialog } from './components/SettingsDialog.tsx'
import { brakeToast } from './brake.ts'
import { ShortcutsHelp } from './components/ShortcutsHelp.tsx'
import { CloseDialog } from './components/CloseDialog.tsx'
import { CloseListDialog } from './components/CloseListDialog.tsx'
import { openCloseList, type CloseList, type PickList } from './closeList.ts'
import { StopListDialog } from './components/StopListDialog.tsx'
import { BreakEvenDialog } from './components/BreakEvenDialog.tsx'
import { TickerLauncher } from './components/TickerLauncher.tsx'
import { TopBar } from './components/TopBar.tsx'
import { PopupReport } from './components/useDismiss.ts'
import { isLocked, type Drawing, type Position, type Tool } from './drawings.ts'
import { CrosshairSync } from './crosshair.ts'
import { DrawingsQueue, withPending, type Change, type FlushResult } from './drawingsSync.ts'
import { NOTHING_DRAWN } from './indicators.ts'
import type { Interval } from './interval.ts'
import { remember, typedTicker, type Ticker } from './launcher.ts'
import {
  chartCount,
  destinationOf,
  MAX_CHARTS,
  addChart,
  closeChart,
  keysAfterClose,
  loadLayout,
  saveLayout,
  setActive,
  setKind,
  syncChange,
  syncHiddenInterval,
  setSync,
  type SyncGroup,
  updateChart,
  type ChartConfig,
  type LayoutKind,
  type Sizes,
} from './layout.ts'
import { loadRecents, saveRecents } from './recents.ts'
import { withMark, type FillMark } from './fillMarks.ts'
import {
  delayToast,
  entryCancelledToast,
  fillToast,
  isEntryCancelled,
  isOrderDelayed,
  isOrderFilled,
  isOrderRejected,
  rejectionToast,
  shownByDialog,
} from './orderNotices.ts'
import type { Session } from './marketStatus.ts'
import { SettingsQueue } from './settingsSync.ts'
import { CLIENT_ID, areSettingsUnapplied, isPrefsUnsaved, prefs, subscribePrefs, subscribeRemotePrefs } from './prefs.ts'
import { ToastStack } from './components/ToastStack.tsx'
import {
  dismissToast as dismissToastOf,
  loadToastPrefs,
  saveToastPrefs,
  toastsAfter,
  type Toast,
  type ToastPrefs,
} from './toasts.ts'
import { adoptSettings, loadSettings, reloadsCharts, saveSettings, toggledPremarket, type Overrides, type Values } from './settings.ts'
import {
  ACCOUNT,
  WATCHLIST,
  WATCHLIST_ADD,
  JOURNAL,
  LOGS,
  RECONNECT,
  ACTIVATE_CHART,
  ADD_CHART,
  activatedChart,
  BUBBLES,
  HIDE_DRAWINGS,
  HIDE_OVERLAYS,
  HLINE_TOOL,
  LAUNCHER,
  LIQUIDITY_MAP,
  MAXIMIZE_CHART,
  OPEN_CALL,
  OPEN_CALL_AUTO,
  OPEN_LONG,
  OPEN_LONG_AUTO,
  REPLAY_BACK,
  REPLAY_FORWARD,
  REPLAY_PLAY,
  REPLAY_TOGGLE,
  OPEN_PUT,
  OPEN_PUT_AUTO,
  OPEN_SHORT,
  OPEN_SHORT_AUTO,
  PLACE_STOP,
  PLACE_TAKE_PROFIT,
  PLACE_TRAIL,
  TRANSMIT_PENDING,
  DISCARD_PENDING,
  BREAK_EVEN_STOP,
  CLOSE_HALF,
  CLOSE_PARTIAL,
  partialPercent,
  CLOSE_ALL,
  PREMARKET,
  RECT_TOOL,
  LONG_TOOL,
  SHORT_TOOL,
  RESET_VIEW,
  SETTINGS,
  SHORTCUTS_HELP,
  TREND_TOOL,
  TYPED_INTERVAL,
  TYPED_TICKER,
  type Shortcut,
} from './shortcut.ts'
import {
  armRefusal,
  failureNotice,
  holdingOf,
  nextArmed,
  protectConfirm,
  protectDetail,
  protectionOf,
  protectQuestion,
  type ProtectKind,
  sourceOf,
  type ProtectRequest,
  type Protection,
} from './protectiveOrders.ts'
import { openStopList, stoppable, targetRefusal, underlyingProtectionOf } from './underlyingStop.ts'
import {
  CandleListeners,
  keepTickers,
  ofSessionKey,
  only,
  receive,
  sessionKey,
  withLiveProfile,
  type TickersData,
} from './tickerData.ts'
import { TrailDialog } from './components/TrailDialog.tsx'
import { chosenInterval, readTrailSettings, trailIntervalOf, trailRequestOf, typedStart, trailToast, type TrailRequest } from './trail.ts'
import { loadChartColors, saveChartColors, withThemeColors, type ChartColorOverrides, type ThemeColors } from './chartColors.ts'
import { applyFont, loadFont, saveFont, type FontId } from './font.ts'
import {
  applyTheme,
  cacheTheme,
  loadTheme,
  loadThemePair,
  saveTheme,
  saveThemePair,
  sideOf as themeSideOf,
  type ThemeId,
  type ThemeSide,
} from './theme.ts'
import { guessLatestSession } from './time.ts'
import type { AccountMessage,
  BrakeMessage, BracketPreview, ChainQuotesMessage, OrderRow, PositionRow, Profile, TrailRow } from './types.ts'
import { loadRemembered, rememberDistances, rememberUnderlying, type LegKind } from './bracket.ts'
import {
  BracketAsks,
  chartFor,
  CONFIRM_FOR_MS,
  contractFailed,
  disarm,
  dragLeg,
  failureNotice as bracketFailureNotice,
  addLeg,
  chartShows,
  draggedLeg,
  entryKinds,
  openOnAccount,
  type AskedLegs,
  type Click,
  openRefusalNotice,
  pairingFailed,
  pairingWanted,
  removeLeg,
  sendFailed,
  settlePlaced,
  transmit,
  transmitBar,
  withPairing,
  type ChartShown,
  type PendingBracket,
  type PlacedBracket,
} from './pendingBracket.ts'
import type { BracketOnChart } from './components/PendingBracketBar.tsx'
import type { EntryLegsOnChart } from './components/EntryLegButtons.tsx'
import { useAskEach } from './useAskEach.ts'
import {
  hear,
  useBackendSocket,
  type ConnectionStatus,
  type ChainWatch,
  type EntryWatch,
  type WatchSubscription,
} from './ws.ts'
import { useSleep, useWake } from './wake.ts'

// Where an Open of shares, one of a future and one of options are set, and whether each starts with a stop added
const openTicketsOf = (effective: Values) => ({
  shares: openTicketOf(effective),
  futures: openTicketOf(effective, true),
  options: optionTicketOf(effective),
  // The contract is picked in the Open dialog, so a drawn position's options go there (spec 75)
  manualContract: effective.opt_selection === 'manual',
})

const NO_LINES: OrderLine[] = []
const NO_TRAILS: TrailRow[] = []
const NO_STRINGS: string[] = []
const NO_NUMBERS: number[] = []

// A placed pending Open after Escape or the replay: gone, unless it is being sent
function discardPlaced<T extends PlacedOpen>(placed: T): T | null {
  return discardOpen(placed.pending) === null ? null : placed
}

// The actions of a holding that open a dialog; a Bracket is previewed on the chart
type DialogAction = Exclude<PositionAction, { kind: 'bracket' }>

// Whether a key pressed there types in it
function inTextField(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)
  )
}

// Whether the focus is on something Space presses or moves itself
function onControl(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    target.closest(
      'button, a[href], select, input, summary, [role="button"], [role="tab"], [role="option"], [role="menuitem"], [role="slider"], [role="checkbox"], [role="switch"]',
    ) !== null
  )
}

function App() {
  // The theme kept, one for every chart. index.html set it before the first
  // paint; choosing another applies it, keeps it and tells the charts
  const [theme, setTheme] = useState(loadTheme)
  useEffect(() => applyTheme(theme), [theme])
  const chooseTheme = useCallback((id: ThemeId) => {
    // Applied now, so the charts read its colors as they get it
    applyTheme(id)
    saveTheme(id)
    setTheme(id)
  }, [])
  // The light and the dark theme the top bar's button goes between, kept
  const [themePair, setThemePair] = useState(() => loadThemePair(loadTheme()))
  const themeSide = themeSideOf(theme, themePair)
  // The pair is kept here too: derived from the theme in use, it would change with it
  const toggleTheme = useCallback(() => {
    saveThemePair(themePair)
    chooseTheme(themePair[themeSide === 'dark' ? 'light' : 'dark'])
  }, [themePair, themeSide, chooseTheme])
  const chooseSideTheme = useCallback(
    (side: ThemeSide, id: ThemeId) => {
      const next = { ...themePair, [side]: id }
      setThemePair(next)
      saveThemePair(next)
      if (side === themeSide) chooseTheme(id)
    },
    [themePair, themeSide, chooseTheme],
  )
  // The font kept, applied before the first render (main.tsx). The state
  // changes once it's applied, so the charts write with it as they hear of it
  const [font, setFont] = useState(loadFont)
  const chooseFont = useCallback((id: FontId) => {
    saveFont(id)
    void applyFont(id).then(() => setFont(id))
  }, [])
  // The tickers last loaded, kept (ADR 0013)
  const [recents, setRecents] = useState(loadRecents)
  // The charts, their tickers, intervals and layers, kept
  const [layout, setLayout] = useState(loadLayout)
  // What each chart shows, as it last said, by its index
  const [reports, setReports] = useState<(ChartReport | undefined)[]>([])
  // What's of each ticker the charts have, and who hears the live candles
  const [tickers, setTickers] = useState<TickersData>({})
  const [candleListeners] = useState(() => new CandleListeners())
  // Hands the crosshair under the pointer from chart to chart
  const [crosshairs] = useState(() => new CrosshairSync())
  // What each ticker recorded of its liquidity in the session shown, by sessionKey
  const [recorded, setRecorded] = useState<Record<string, RecordedLiquidity>>({})
  // The backend's status as last heard (null before it first answers), and
  // how many times it came back able to serve what it couldn't
  const [heard, setHeard] = useState<ConnectionStatus | null>(null)
  const [comebacks, setComebacks] = useState(0)
  // The session the top bar shows before the chart says
  const [guessedSession] = useState(() => guessLatestSession(new Date()))
  // Each chart's handle, by its index: the top bar and the shortcuts act on the active one's
  const chartRefs = useRef<(ChartViewHandle | null)[]>([])
  // What the launcher opened with, null while it's closed
  const [launcher, setLauncher] = useState<string | null>(null)
  // The launcher in add mode, for the watchlist's "+"
  const [adding, setAdding] = useState(false)
  // Why the backend last refused to add a ticker, until the next add
  const [watchlistNotice, setWatchlistNotice] = useState<string | null>(null)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  // Whether the settings dialog is open, and the overrides kept (the backend applies them, ADR 0013)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settings, setSettings] = useState<Overrides>(loadSettings)
  // The settings' queue to the backend; a set it can't take waits in the kept state (prefs), which sends it
  // again when the backend is back, and says so while it waits
  const [settingsQueue] = useState(() => new SettingsQueue((overrides) => putSettings(overrides, CLIENT_ID)))
  const settingsUnsaved = useSyncExternalStore(subscribePrefs, areSettingsUnapplied)
  // A change to the kept state (the theme, the layout…) the backend hasn't taken
  const prefsUnsaved = useSyncExternalStore(subscribePrefs, isPrefsUnsaved)
  // The trading limits in effect, as the backend last said; a failed ask keeps the last
  const [limits, setLimits] = useState<TradingLimits | null>(null)
  // Where an Open of shares is set (spec 67), and whether one on the chart starts with a stop
  const [openTickets, setOpenTickets] = useState(() => openTicketsOf({}))
  const refreshLimits = useCallback(() => {
    fetchSettings().then(
      (answer) => {
        setLimits(limitsOf(answer.effective))
        setOpenTickets(openTicketsOf(answer.effective))
      },
      () => {},
    )
  }, [])
  // IB's rejections of orders we sent and the fills of the account, as popups
  const [toasts, setToasts] = useState<Toast[]>([])
  const fillSerial = useRef(0)
  // Where they pop up and for how long, kept
  const [toastPrefs, setToastPrefs] = useState<ToastPrefs>(loadToastPrefs)
  const dismissToast = useCallback(
    (key: string) => setToasts((shown) => dismissToastOf(shown, key)),
    [],
  )
  // What pops up an alert (spec 56), kept
  const [alertPrefs, setAlertPrefs] = useState(loadAlertPrefs)
  const chooseAlertPrefs = useCallback((prefs: AlertPrefs) => {
    setAlertPrefs(prefs)
    saveAlertPrefs(prefs)
  }, [])
  const soundAlert = useAlertSound(alertPrefs.sound, alertPrefs.tone)
  // A browser may list its voices only some time after being asked: before the first alert
  useEffect(() => {
    if (alertPrefs.speak) installedVoices()
  }, [alertPrefs.speak])
  const noticeAlert = useCallback((text: string) => {
    const serial = fillSerial.current++
    setToasts((shown) => toastsAfter(shown, { key: `alert:${serial}`, kind: 'alert', text }))
    if (alertPrefs.notify) notifyIfAway(text)
    soundAlert()
  }, [alertPrefs.notify, soundAlert])
  // A market alert, said aloud too if wanted (spec 62); the companion's are not
  const noticeMarketAlert = useCallback(
    (text: string, spoken: string) => {
      noticeAlert(text)
      const { speak, voice, sound, tone } = alertPrefs
      if (speak) speakAlert(spoken, voice, sound ? toneSeconds(tone) * 1000 : 0)
    },
    [alertPrefs, noticeAlert],
  )
  // The candle and background colors each theme overrides, kept
  const [chartColors, setChartColors] = useState<ChartColorOverrides>(loadChartColors)
  const chooseChartColors = useCallback(
    (id: ThemeId, colors: ThemeColors) =>
      setChartColors((before) => {
        const next = withThemeColors(before, id, colors)
        saveChartColors(next)
        return next
      }),
    [],
  )
  // The Market Internals Score's market and lines, and its panel, kept
  const [misPrefs, setMisPrefs] = useState(loadMisPrefs)
  const chooseToastPrefs = useCallback((prefs: ToastPrefs) => {
    setToastPrefs(prefs)
    saveToastPrefs(prefs)
  }, [])
  // Whether a holding flashes at steps of its P&L (spec 81), and the steps, kept
  const [pnlFlashPrefs, setPnlFlashPrefs] = useState(loadPnlFlashPrefs)
  const choosePnlFlashPrefs = useCallback((prefs: PnlFlashPrefs) => {
    setPnlFlashPrefs(prefs)
    savePnlFlashPrefs(prefs)
  }, [])
  // Save: sent first; a refusal stores nothing and goes back to the dialog, anything else
  // (the backend down included) stores them and closes it
  const saveOverrides = useCallback(
    async (overrides: Overrides) => {
      const result = await settingsQueue.submit(overrides)
      if (result.refusal) return result.refusal
      // The backend took it (applied and kept it), or is down and prefs sends it when it is back
      if (result.unsaved) saveSettings(overrides)
      else adoptSettings(overrides)
      refreshLimits()
      setSettings(overrides)
      setSettingsOpen(false)
      return null
    },
    [settingsQueue, refreshLimits],
  )
  // What the interval dialog opened with, null while it's closed
  const [intervalDialog, setIntervalDialog] = useState<string | null>(null)
  // Whether removing all of the ticker's drawings is being asked to confirm
  const [confirmRemoveAll, setConfirmRemoveAll] = useState(false)
  // The Open dialog (spec 25): the side and the ticker it opened on, null while closed
  const [openOrder, setOpenOrder] = useState<{
    kind: OpenKind
    symbol: string
    auto: boolean
    drawn?: DrawnPrices
  } | null>(null)
  // A line of a contract chart dropped on a new price (spec 32): the move
  // waiting for the account to show it, and, in LIVE, the one asked about first
  // The moves waiting for the account, one per line (a second drop doesn't
  // take over the first's)
  const [orderPending, setOrderPending] = useState<readonly PendingMove[]>([])
  // The LIVE question, with the contract it was asked on
  // The orders a click on a pill's cross waits to cancel (a Bracket's together)
  const [cancelAsk, setCancelAsk] = useState<{ rows: OrderRow[]; lineId: number; target?: boolean } | null>(null)
  const [orderAsk, setOrderAsk] = useState<{ line: OrderLine; price: number } | null>(null)
  // The order line whose quantity was clicked (ADR 0019), until the dialog is answered
  const [quantityAsk, setQuantityAsk] = useState<number | null>(null)
  // The connected account's Managed Trails (spec 74), and the armed one's panel
  const [trails, setTrails] = useState<TrailRow[]>(NO_TRAILS)
  const keptTrail = useSyncExternalStore(subscribePrefs, () => prefs.get('trail'))
  const trailSettings = useMemo(() => readTrailSettings(keptTrail), [keptTrail])
  const trailStart = useSyncExternalStore(typedStart.subscribe, typedStart.get)
  const trailInterval = useSyncExternalStore(chosenInterval.subscribe, chosenInterval.get)
  // The holding whose trail's panel is open, by conId
  const [trailOpen, setTrailOpen] = useState<number | null>(null)
  // A protective order's shortcut armed on a chart (spec 37), by the chart's
  // index; and, in LIVE, the one asked about first, with what it would do
  // An Underlying stop's says which option it is for (spec 73)
  const [armed, setArmed] = useState<{ kind: ProtectKind; index: number; option?: number } | null>(null)
  // The holdings of the active chart's ticker the stop's shortcut asks to choose from
  const [stopList, setStopList] = useState<(PickList & { symbol: string; kind: 'stop' | 'take_profit' | 'trail' }) | null>(null)
  const [protectAsk, setProtectAsk] = useState<{
    request: ProtectRequest
    protection: Protection
    detail: string
    trail?: TrailRequest
  } | null>(null)
  // Whether the account drawer's Cancel dialog is open (it keeps its own state)
  const [closeDialogOpen, setCloseDialogOpen] = useState(false)
  // The holding a Close, Close Half or BE button, or its shortcut, asks about
  const [positionAction, setPositionAction] = useState<DialogAction | null>(null)
  // The trading journal's dialog (spec 77)
  const [journalOpen, setJournalOpen] = useState(false)
  // The holdings a close shortcut lists (spec 61)
  const [closeList, setCloseList] = useState<CloseList | null>(null)
  // The one pending Bracket of the app (spec 55), on one of the charts
  const [bracket, setBracket] = useState<PlacedBracket | null>(null)
  // A Transmit is in flight: no second one, and no other Bracket is started
  const sendingBracket = useRef(false)
  // The one pending Open (spec 67), on one of the charts: never beside a pending Bracket
  const [placedOpen, setPlacedOpen] = useState<(PlacedOpen & { id: number }) | null>(null)
  // The position being dragged that a pending Open is entered from (spec 75)
  const [draggedDrawing, setDraggedDrawing] = useState<Drawing | null>(null)
  // As sendingBracket, and what tells a pending Open from the one before
  const sendingOpen = useRef(false)
  const openSerial = useRef(0)
  // Starts an Open from its shortcut, whose function is set once the charts are known
  const openRef = useRef<(kind: OpenKind, symbol: string, auto: boolean) => void>(() => {})
  // Sends or discards what is pending from its shortcut, set likewise
  const pendingKeysRef = useRef({ transmit: () => {}, discard: () => {} })
  // The Bracket asked for and not answered yet, which acts only if the user hasn't moved on
  const [bracketAsks] = useState(() => new BracketAsks())
  // The ticker of the Open dialog, for the message handler: it shows IB's
  // rejection of its own Confirm, so the top bar doesn't
  const openSymbolRef = useRef<string | null>(null)
  const openSymbol = openOrder?.symbol ?? null
  // What the Open dialog quotes live, and the last quote heard of it
  const [entryWatch, setEntryWatch] = useState<EntryWatch | null>(null)
  // The top bar's, which keeps IB's hours
  const [marketSession, setMarketSession] = useState<Session>('open')
  const [entryQuote, setEntryQuote] = useState<EntryQuote | null>(null)
  const watchEntry = useCallback((target: EntryWatch | null) => {
    setEntryWatch(target)
    // A quote of another instrument isn't this one's
    setEntryQuote(null)
  }, [])
  // The chain the Open dialog lists (manual selection) streamed live, and the last message heard of it
  const [chainWatch, setChainWatch] = useState<ChainWatch | null>(null)
  const [chainQuotes, setChainQuotes] = useState<ChainQuotesMessage | null>(null)
  const watchChain = useCallback((target: ChainWatch | null) => {
    setChainWatch(target)
    // Quotes of another chain aren't this one's
    setChainQuotes(null)
  }, [])
  useEffect(() => {
    openSymbolRef.current = openSymbol
  }, [openSymbol])
  // Whether the active chart takes the whole layout: not kept, and undone by
  // another layout
  const [maximized, setMaximized] = useState(false)
  // Each chart's key by its place, which goes with it when one before it is closed
  const [chartKeys, setChartKeys] = useState(() => Array.from({ length: MAX_CHARTS }, (_, key) => key))
  // The drawings of each ticker as last loaded, with each change since: on
  // screen at once, saved in the backend as it can be
  const [drawingsOf, setDrawingsOf] = useState<Record<string, Drawing[]>>({})
  // The tickers whose drawings couldn't be loaded, the last time they were asked
  const [drawingsFailed, setDrawingsFailed] = useState<string[]>([])
  // Whether a change hasn't been saved yet, the backend down or failing
  const [drawingsUnsaved, setDrawingsUnsaved] = useState(false)
  // The account as last heard, and whether its drawer is open and how tall
  const [account, setAccount] = useState<AccountMessage | null>(null)
  // How the day goes against the Trading Brake's rules in force (spec 80)
  const [brake, setBrake] = useState<BrakeMessage | null>(null)
  // The holdings the roll left behind already told of, once each (spec 72)
  const toldOldMonths = useRef<ReadonlySet<number>>(new Set())
  // Today's session's executions, which the charts mark (spec 33)
  const [fillMarks, setFillMarks] = useState<FillMark[]>([])
  // The entries whose position was drawn, or that were there before the page: never drawn again, deleted or not
  const [entriesDone] = useState(() => new Set<string>())
  const [drawer, setDrawer] = useState(loadDrawer)
  // The tabs the holdings are sorted into (spec 54)
  const [positionTabs, setPositionTabs] = useState(loadPositionTabs)
  // Whether the drawer asks to close one of them
  const [tabDialogOpen, setTabDialogOpen] = useState(false)
  // The option a chart shows instead of its ticker (spec 31), by the chart's
  // index: temporary, never saved, replaced by loading any ticker in it
  // Reconnecting to IB (the top bar's button and its shortcut), whose
  // function is set once the status is known
  const [reconnecting, setReconnecting] = useState<ReconnectState>('idle')
  const reconnectRef = useRef<() => void>(() => {})
  const addActiveRef = useRef<() => void>(() => {})
  // Flips the pre-market setting as the dialog would: saved, sent and the charts reloaded (spec 30)
  const premarketRef = useRef<() => void>(() => {})
  const toggleDrawer = useCallback(() => setDrawer((before) => ({ ...before, open: !before.open })), [])
  // The watchlist (spec 23): its sidebar, the symbols as last loaded with each
  // change since, and the changes waiting to be saved in the backend
  const [sidebar, setSidebar] = useState(loadSidebar)
  // Whether its playbook is being edited (spec 63)
  const [playbookOpen, setPlaybookOpen] = useState(false)
  // The trading companion's panel (spec 57)
  const [companionPanel, setCompanionPanel] = useState(loadCompanionPanel)
  // The backend's logs (spec 47): the panel, and the entries the backend sent while it's open
  const [logsPanel, setLogsPanel] = useState(loadLogs)
  const [logEntries, setLogEntries] = useState<LogEntry[]>([])
  const [watchlist, setWatchlist] = useState<string[]>([])
  const [watchlistUnsaved, setWatchlistUnsaved] = useState(false)
  // The quotes last heard of the list's symbols (ticket 03)
  const [loaded, setLoadedState] = useState<LoadedState>(NOTHING_LOADED)
  // Load or let go of a ticker's GEX or liquidity (spec 26): the backend tells
  // every page when it has, so a failure only shows
  const toggleLoaded = useCallback((symbol: string, kind: LoadKind, on: boolean) => {
    setLoaded(symbol, kind, on).catch((failure: unknown) => {
      setToasts((shown) =>
        toastsAfter(shown, {
          key: `load-${symbol}-${kind}`,
          kind: 'error',
          text: `Couldn't ${on ? 'load' : 'stop loading'} ${symbol}'s ${kind === 'gex' ? 'GEX' : 'liquidity'}: ${reasonOf(failure)}`,
        }),
      )
    })
  }, [])
  const [quotes, setQuotes] = useState<Quote[]>([])
  const [quotesStale, setQuotesStale] = useState(false)
  const [watchlistQueue] = useState(() => new WatchlistQueue(saveWatchlistChange, fetchWatchlist))
  const toggleLogs = useCallback(() => setLogsPanel((before) => ({ ...before, open: !before.open })), [])
  const toggleSidebar = useCallback(() => setSidebar((before) => ({ ...before, open: !before.open })), [])
  const [tool, setTool] = useState<Tool>('cursor')
  // Every drawing hidden, in memory only: choosing a tool shows them again
  const [drawingsHidden, setDrawingsHidden] = useState(false)
  // GEX, liquidity and indicators hidden on every chart, in memory only
  const [overlaysHidden, setOverlaysHidden] = useState(false)
  const [selectedDrawing, setSelectedDrawing] = useState<string | null>(null)
  // The changes waiting to be saved, sent in order, and the drawings loaded
  // with them laid over
  const [drawingsQueue] = useState(() => new DrawingsQueue(saveDrawingChange, fetchDrawings))
  // How many times the backend came back after being down: what it couldn't
  // take or give of the drawings is asked again, IB up or not
  const [backendBacks, setBackendBacks] = useState(0)
  // How many times the tickers' drawings were asked for again: one chosen
  // again, back after failing to load, or with a change the backend refused
  const [drawingsReloads, setDrawingsReloads] = useState(0)
  // How many popups of the top bar (a dropdown, the session's calendar) are
  // open: Escape and Delete are theirs meanwhile. Read by the keys as they
  // come, not as rendered, so a key pressed as one opens finds it open
  const popupsOpen = useRef(0)
  const reportPopup = useCallback((open: boolean) => {
    popupsOpen.current += open ? 1 : -1
  }, [])
  // The active chart, and those shown: those its layout has room for
  const active = layout.active
  const activeConfig = layout.charts[active]
  const shownCount = chartCount(layout.kind)
  const shownCharts = Array.from({ length: shownCount }, (_, index) => index)
  // The orders on each ticker chart's stock (spec 34), and its options'
  // Underlying stops (spec 69), as lines
  const tickerLinesOf = useMemo(
    () =>
      tickerLinesBySymbol(
        layout.charts.slice(0, chartCount(layout.kind)).map((chart) => chart.symbol),
        account,
        trails,
      ),
    [layout.charts, layout.kind, account, trails],
  )
  const activeChart = useCallback(() => chartRefs.current[active] ?? null, [active])
  // A dialog open: the page's own keys wait for it to close
  const dialogOpen =
    launcher !== null ||
    adding ||
    shortcutsOpen ||
    settingsOpen ||
    intervalDialog !== null ||
    confirmRemoveAll ||
    openOrder !== null ||
    orderAsk !== null ||
    cancelAsk !== null ||
    quantityAsk !== null ||
    protectAsk !== null ||
    trailOpen !== null ||
    positionAction !== null ||
    closeList !== null ||
    stopList !== null ||
    closeDialogOpen ||
    tabDialogOpen ||
    journalOpen ||
    playbookOpen

  // The active chart over the whole layout, or back (⌥+click; ⌥Enter does the same in the key handler)
  const toggleMaximize = () => {
    if (!dialogOpen && shownCount > 1) setMaximized((before) => !before)
  }

  useEffect(() => saveRecents(recents), [recents])
  useEffect(() => saveLayout(layout), [layout])
  useEffect(() => saveDrawer(drawer), [drawer])
  useEffect(() => savePositionTabs(positionTabs), [positionTabs])
  useEffect(() => saveSidebar(sidebar), [sidebar])
  useEffect(() => saveCompanionPanel(companionPanel), [companionPanel])
  useEffect(() => saveLogs(logsPanel), [logsPanel])
  // Its first too: off a chart's switch, gone from the layout once that's saved
  useEffect(() => saveMisPrefs(misPrefs), [misPrefs])
  // What another page kept (or this one read again once the backend was back) is laid in the state
  // here; saving it back keeps nothing new, so the pages don't echo each other (prefs.set)
  useEffect(
    () =>
      subscribeRemotePrefs((key) => {
        if (key === 'theme-pair') setThemePair(loadThemePair(loadTheme()))
        else if (key === 'theme') {
          const id = loadTheme()
          // Applied now, as chooseTheme does, so the charts read its colors as they get it
          applyTheme(id)
          cacheTheme(id)
          setTheme(id)
        } else if (key === 'font') {
          const id = loadFont()
          void applyFont(id).then(() => setFont(id))
        } else if (key === 'layout') setLayout(loadLayout())
        else if (key === 'recents') setRecents(loadRecents())
        else if (key === 'toasts') setToastPrefs(loadToastPrefs())
        else if (key === 'pnl-flash') setPnlFlashPrefs(loadPnlFlashPrefs())
        else if (key === 'alerts') setAlertPrefs(loadAlertPrefs())
        else if (key === 'internals') setMisPrefs(loadMisPrefs())
        else if (key === 'chart-colors') setChartColors(loadChartColors())
        else if (key === 'account') setDrawer(loadDrawer())
        else if (key === 'position-tabs') setPositionTabs(loadPositionTabs())
        else if (key === 'watchlist') setSidebar(loadSidebar())
        else if (key === 'companion') setCompanionPanel(loadCompanionPanel())
        else if (key === 'logs') setLogsPanel(loadLogs())
        else if (key === 'settings') setSettings(loadSettings())
      }),
    [],
  )

  // The active chart as it last said, else as it opens
  const view: ChartReport = reports[active] ?? {
    requested: { symbol: activeConfig.symbol, interval: activeConfig.interval },
    loaded: null,
    shownSymbol: null,
    drawingKey: null,
    failed: false,
    latestSession: guessedSession,
    session: guessedSession,
    recordedSessions: NO_STRINGS,
    profileLabels: NO_STRINGS,
    profileLabel: '',
    dtes: NO_NUMBERS,
    indicatorStatuses: NOTHING_DRAWN,
    linesShown: true,
    pastSession: null,
    future: null,
  }
  const shownReports = shownCharts.flatMap((index) => reports[index] ?? [])
  // A chart no longer shown says nothing: back, it opens anew
  if (reports.length > shownCount) setReports(reports.slice(0, shownCount))
  // The ticker the Open dialog opens on: the active chart's, as asked for
  const activeSymbol = view.requested.symbol

  // The tickers the charts have: each one's asked for and shown, or before
  // it says, the one it opens with. Another one's data is let go of
  const tickerSymbols = [
    ...new Set(
      shownCharts.flatMap((index) => {
        const report = reports[index]
        if (!report) return [layout.charts[index].symbol]
        return [report.requested.symbol, ...(report.loaded ? [report.loaded.symbol] : [])]
      }),
    ),
  ].filter((symbol) => symbol !== '')
  const keptTickers = keepTickers(tickers, tickerSymbols)
  if (keptTickers !== tickers) setTickers(keptTickers)
  // The replay (spec 64): every chart at one clock over one session
  const replay = useReplay(tickerSymbols, comebacks)
  const replaying = replay.chart !== null
  const replayRef = useRef(replay)
  useEffect(() => {
    replayRef.current = replay
  })
  // The drawings kept: those of each ticker on a chart, and of each contract
  // (`opt:<conId>`, apart from its underlying's)
  const drawingKeys = [
    ...tickerSymbols,
    ...new Set(
      layout.charts.slice(0, shownCount).flatMap((chart) => {
        const target = contractOfChart(chart)
        return target ? [drawingKeyOf(target)] : []
      }),
    ),
  ]
  const keptDrawings = only(drawingsOf, drawingKeys)
  if (keptDrawings !== drawingsOf) setDrawingsOf(keptDrawings)
  if (drawingsFailed.some((symbol) => !drawingKeys.includes(symbol))) {
    setDrawingsFailed(drawingsFailed.filter((symbol) => drawingKeys.includes(symbol)))
  }
  // What the charts' candles loaded of, live or not: the socket's
  // subscriptions, and the liquidity recorded of each ticker's session
  // The chart showing a contract (spec 31) watches its price instead of its ticker
  // Each chart of the layout may show its own contract, kept with it
  const contractTargets = layout.charts.slice(0, shownCount).map(contractOfChart)
  // The orders on the contracts shown, as lines, per chart; the move waiting
  // for the account is over once the account shows it
  const contractKey = contractTargets.map((target) => target?.conId ?? 0).join(',')
  const contractLines = useMemo(
    () => contractTargets.map((target) => (target ? orderLinesOf(target, account, trails) : NO_LINES)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [contractKey, account, trails],
  )
  // The lines of each ticker's chart; the chart
  // showing a contract has the contract's instead
  const linesOfChart = (index: number): OrderLine[] =>
    contractTargets[index]
      ? (contractLines[index] ?? NO_LINES)
      : (tickerLinesOf.get(layout.charts[index]?.symbol ?? '') ?? NO_LINES)
  // Only those a chart draws (not on a past session, which ChartView reports),
  // each order once even when its ticker is on several charts
  const shownLines = shownLinesOf(
    layout.charts.slice(0, shownCount).map((_, index) => ({
      lines: linesOfChart(index),
      drawn: reports[index]?.linesShown ?? true,
    })),
  )
  const waitingMove = settle(orderPending, shownLines)
  if (waitingMove !== orderPending) setOrderPending(waitingMove)
  // The question is about a line of a chart: not once that chart shows
  // another contract or ticker, or the order is gone
  if (orderAsk !== null && !shownLines.some((line) => line.id === orderAsk.line.id)) setOrderAsk(null)
  if (cancelAsk !== null && !shownLines.some((line) => line.id === cancelAsk.lineId)) setCancelAsk(null)
  if (quantityAsk !== null && !shownLines.some((line) => line.id === quantityAsk)) setQuantityAsk(null)
  // A notice on screen for a move that didn't go through: the line is back
  const noticeMove = useCallback((text: string) => {
    const serial = fillSerial.current++
    setToasts((shown) => toastsAfter(shown, { key: `move:${serial}`, kind: 'error', text }))
  }, [])
  // Sends a line's new price; the line stays at it until the account shows it
  const sendMove = useCallback(
    async (line: OrderLine, price: number) => {
      setOrderPending((before) => withMove(before, { id: line.id, price }))
      // A trail's start line is no order: it is the trail that is changed
      const change = async () => {
        if (!line.start || !line.trail) return (await changeOrderPrice(orderIdOf(line), price, line.target)).price
        const done = await editTrail(line.trail.conId, { quantity: line.trail.quantity, start_price: price })
        return done.start_price ?? price
      }
      try {
        const taken = await change()
        // The backend's tick is the one that counts
        setOrderPending((before) =>
          before.some((move) => move.id === line.id) ? withMove(before, { id: line.id, price: taken }) : before,
        )
      } catch (failure) {
        setOrderPending((before) => withoutMove(before, line.id))
        noticeMove(rejectionNotice(line, reasonOf(failure), price))
      }
    },
    [noticeMove],
  )
  // PAPER sends on release; LIVE asks first, with the old and the new price
  const dropOrder = useCallback(
    (line: OrderLine, price: number) => {
      if (account?.available && account.mode === 'live') {
        // The line stays where it was dropped while the question is open; a
        // drop on another line meanwhile leaves that one's alone
        setOrderPending((before) => withMove(before, { id: line.id, price }))
        setOrderAsk({ line, price })
      } else void sendMove(line, price)
    },
    [account, sendMove],
  )
  // The holding the active chart can protect (spec 37): the contract's, else
  // its ticker's shares. Armed, the chart shows the order bar; not once it is
  // another chart that is active, a past session, a dialog, or nothing left to
  // protect
  const activeContract = contractOfChart(layout.charts[active])
  const activeHolding = holdingOf(account, activeContract, activeConfig.symbol)
  const holdingProtection = protectionOf(
    activeHolding,
    // A future's by its month, MNQ Dec26
    activeContract?.name ?? (activeHolding?.sec_type === 'FUT' ? instrumentName(activeHolding) : activeConfig.symbol),
  )
  // An option chosen on its underlying's chart, at that ticker's price
  const optionProtection = (id: number, kind: ProtectKind) =>
    activeContract !== null
      ? null
      : underlyingProtectionOf(
          account,
          id,
          activeConfig.symbol,
          tickers[activeConfig.symbol]?.spot ?? null,
          kind === 'underlying_target',
        )
  const activeProtection = armed?.option === undefined ? holdingProtection : optionProtection(armed.option, armed.kind)
  const armedOnActive = useMemo(
    () =>
      armed !== null &&
      armed.index === active &&
      !dialogOpen &&
      view.linesShown &&
      activeProtection?.last != null
        ? {
            kind: armed.kind,
            protection:
              // A future's trail is IB's: the app doesn't move one of its own (spec 74)
              armed.kind === 'trail' && activeProtection.tick === undefined
                ? { ...activeProtection, trail: trailSettings, trailStart, trailInterval, trailChart: activeConfig.interval }
                : activeProtection,
          }
        : null,
    [armed, active, dialogOpen, view.linesShown, activeProtection, trailSettings, trailStart, trailInterval, activeConfig.interval],
  )
  if (armed !== null && armedOnActive === null) setArmed(null)
  const noticeInfo = useCallback((text: string) => {
    const serial = fillSerial.current++
    setToasts((shown) => toastsAfter(shown, { key: `protect:${serial}`, kind: 'info', text }))
  }, [])

  // A holding left in the old month is only told of: the app never closes or rolls it
  useEffect(() => {
    const { notices, told } = oldMonthNotices(account, toldOldMonths.current)
    toldOldMonths.current = told
    notices.forEach(noticeMove)
  }, [account, noticeMove])
  const sendProtect = useCallback(
    async (request: ProtectRequest, protection: Protection, trail?: TrailRequest) => {
      try {
        const done = trail ? await placeTrail(protection.id, trail) : await protectOrder(protection.id, request)
        noticeInfo(done.notice)
      } catch (failure) {
        noticeMove(failureNotice(request.kind, protection, reasonOf(failure)))
      }
    },
    [noticeInfo, noticeMove],
  )
  // PAPER sends on the click; LIVE asks first, saying what it will do
  const placeProtect = useCallback(
    async (request: ProtectRequest) => {
      if (armedOnActive === null) return
      const { protection } = armedOnActive
      setArmed(null)
      // A trail is a Managed one (spec 74): the backend moves its stop
      const trail =
        request.kind === 'trail' && protection.trail
          ? trailRequestOf(request, protection.trail, sourceOf(protection), trailIntervalOf(activeConfig.interval, protection.trailInterval ?? ''), {
              text: protection.trailStart ?? '',
              last: protection.last ?? request.price,
            })
          : undefined
      if (account?.available && account.mode === 'live') {
        try {
          const preview = trail
            ? await fetchTrail(protection.id, trail)
            : await fetchProtect(protection.id, request.kind, request.price)
          if (!preview.eligible) {
            noticeMove(failureNotice(request.kind, protection, preview.reason ?? 'not possible'))
            return
          }
          const how = trail && { ...trail, below: protection.long }
          setProtectAsk({ request, protection, detail: protectDetail(preview, request.kind, how), trail })
        } catch (failure) {
          noticeMove(failureNotice(request.kind, protection, reasonOf(failure)))
        }
      } else void sendProtect(request, protection, trail)
    },
    [armedOnActive, account, activeConfig.interval, noticeMove, sendProtect],
  )
  // Into a replay of the session the active chart shows, or back to live. What
  // was being done about an order is left: nothing orders from a replay
  const toggleReplay = () => {
    if (replaying) return replay.exit()
    // A continuous future is charted only (spec 71): nothing of it is recorded to replay
    if (isContinuous(view.requested.symbol)) return noticeMove('No replay for futures')
    // Space is the transport's from here, not that of the button clicked last
    if (document.activeElement instanceof HTMLButtonElement) document.activeElement.blur()
    setOpenOrder(null)
    setPositionAction(null)
    setCloseList(null)
    setStopList(null)
    setTrailOpen(null)
    setArmed(null)
    if (bracket !== null && !bracket.pending.sending) setBracket(null)
    setPlacedOpen((before) => before && discardPlaced(before))
    replay.enter(view.session)
  }
  const toggleReplayRef = useRef(toggleReplay)
  useEffect(() => {
    toggleReplayRef.current = toggleReplay
  })

  // While replaying, a button clicked with the pointer gives the focus up, so
  // Space goes on playing and pausing instead of pressing it again. One
  // reached with the keyboard keeps it, and in a dialog they all do
  useEffect(() => {
    if (!replaying) return
    const drop = (event: MouseEvent) => {
      const button = event.detail > 0 && event.target instanceof Element ? event.target.closest('button') : null
      if (button && !button.closest('[role="dialog"]')) button.blur()
    }
    window.addEventListener('click', drop)
    return () => window.removeEventListener('click', drop)
  }, [replaying])

  // The bar on the active chart: for `option`, bought on its ticker, else for its own holding
  const arm = (kind: ProtectKind, option?: number) => {
    // A trail is a trail on the underlying too; a stop or a take profit there is at the underlying's price
    const onUnderlying = { stop: 'underlying_stop', take_profit: 'underlying_target' } as const
    const next = option !== undefined && (kind === 'stop' || kind === 'take_profit') ? onUnderlying[kind] : kind
    const protection = option === undefined ? holdingProtection : optionProtection(option, next)
    const refusal =
      (next === 'underlying_target' && option !== undefined
        ? targetRefusal(account, option, activeConfig.symbol)
        : null) ?? armRefusal(next, view.linesShown, protection)
    if (refusal !== null) {
      setArmed(null)
      noticeMove(refusal)
      return
    }
    // The drawing tool goes back to the cursor, as for another chart
    setTool('cursor')
    setSelectedDrawing(null)
    typedStart.set('')
    setArmed({ kind: next, index: active, option })
  }

  // The shortcuts arm the active chart: the same one again cancels, another
  // switches. Not where it can't be placed, which says why
  const armRef = useRef<(kind: ProtectKind) => void>(() => {})
  useEffect(() => {
    armRef.current = (kind) => {
      const next = nextArmed(armedOnActive?.kind ?? null, kind)
      if (next === null) return setArmed(null)
      // On a ticker's chart each may be its shares' or one of its options'
      const picks = next === 'stop' || next === 'take_profit' || next === 'trail' ? next : null
      const rows = picks && activeContract === null ? stoppable(account, activeConfig.symbol) : []
      if (picks && view.linesShown && rows.length > 1) {
        setArmed(null)
        const list = openStopList(account, activeConfig.symbol)
        setStopList(list && { ...list, symbol: activeConfig.symbol, kind: picks })
        return
      }
      arm(next, rows[0]?.sec_type === 'OPT' ? rows[0].id : undefined)
    }
  })
  // The cross on a pill: a single order is cancelled at once in PAPER, else
  // (LIVE, or a Bracket) the dialog asks
  const cancelOrderLine = useCallback(
    (line: OrderLine) => {
      const rows = cancelRowsOf(line, account)
      if (rows.length === 0) return
      if (cancelNeedsAsk(rows, account?.available === true && account.mode === 'live')) {
        setCancelAsk({ rows, lineId: line.id, target: line.removesTarget })
        return
      }
      cancelOrder(rows[0].id, line.removesTarget).catch((failure) =>
        noticeMove(`Couldn't cancel the ${line.prefix} on ${line.name}: ${reasonOf(failure)}`),
      )
    },
    [account, noticeMove],
  )
  const resizeOrderLine = useCallback((line: OrderLine) => setQuantityAsk(line.id), [])
  const openTrail = useCallback((line: OrderLine) => setTrailOpen(line.trail?.conId ?? null), [])
  // The trail whose panel is open, while it and its holding are still there
  const openedTrail = trails.find((trail) => trail.con_id === trailOpen)
  const openedHolding = account?.available ? account.positions.find((position) => position.id === trailOpen) : undefined
  if (trailOpen !== null && (!openedTrail || !openedHolding)) setTrailOpen(null)
  const resizing = quantityAsk === null ? null : resizeOf(quantityAsk, account)
  const rejectOrder = useCallback(
    (line: OrderLine, reason: string) => noticeMove(rejectionNotice(line, reason)),
    [noticeMove],
  )
  const loadedCharts = shownCharts.flatMap((index) =>
    contractTargets[index] ? [] : (reports[index]?.loaded ?? []),
  )
  const subscriptions: WatchSubscription[] = [
    ...loadedCharts.map(({ symbol, interval }) => ({ symbol, interval })),
    ...contractTargets.flatMap((target) => (target ? [{ con_id: target.conId }] : [])),
  ]
  const recordedKeys = loadedCharts.map(({ symbol, session }) => sessionKey(symbol, session))
  const keptRecorded = only(recorded, recordedKeys)
  if (keptRecorded !== recorded) setRecorded(keptRecorded)

  const reportChart = useCallback((index: number, report: ChartReport) => {
    setReports((before) => {
      if (before[index] === report) return before
      const after = [...before]
      after[index] = report
      return after
    })
  }, [])

  // A ticker is recent once its candles load, and the chart opens with it
  // and its interval next time
  const chartLoaded = useCallback((index: number, ticker: Ticker, interval: Interval) => {
    setRecents((before) => remember(before, ticker))
    setLayout((before) => {
      const chart = before.charts[index]
      return chart && chart.symbol === ticker.symbol && chart.interval === interval
        ? before
        : updateChart(before, index, { symbol: ticker.symbol, interval })
    })
  }, [])

  const liveProfile = useCallback((profile: Profile) => {
    setTickers((before) => withLiveProfile(before, profile))
  }, [])

  // A layer of the active chart changed: the metric, the GEX, the liquidity
  // or the indicators
  const changeActive = (change: Partial<ChartConfig>) => {
    setLayout((before) => syncChange(before, before.active, change))
  }

  // Every shown chart but the active one loads interval: one that fails keeps
  // its own, and chartLoaded writes its config
  const applyIntervalToOthers = (interval: Interval) => {
    shownCharts.forEach((index) => {
      if (index !== active) chartRefs.current[index]?.applyInterval(interval)
    })
  }

  // The active chart takes an interval, and with Interval on every other one
  // does: those shown by loading it, those hidden in their config
  const applyInterval = (interval: Interval) => {
    activeChart()?.applyInterval(interval)
    if (!layout.sync.interval) return
    applyIntervalToOthers(interval)
    setLayout((before) => syncHiddenInterval(before, interval))
  }

  // A Sync charts switch: on, every chart takes the active one's values of
  // its group (the interval: a shown one by loading it, a hidden one only in
  // its config); off, each stays as it is
  const chooseSync = (group: SyncGroup, on: boolean) => {
    setLayout((before) => setSync(before, group, on))
    const interval = layout.charts[active]?.interval
    if (group === 'interval' && on && interval) applyIntervalToOthers(interval)
  }

  // The drawing tool back to the cursor (a trend line half drawn goes with
  // it) and nothing selected
  const putDrawingToolAway = useCallback(() => {
    setTool('cursor')
    setSelectedDrawing(null)
  }, [])

  // Another chart active: its drawings start with the cursor. A press on a
  // drawing of the chart it activates selects it after this, so it stays
  // selected
  const activate = useCallback(
    (index: number) => {
      if (index === layout.active) return
      setLayout((before) => setActive(before, index))
      putDrawingToolAway()
    },
    [layout.active, putDrawingToolAway],
  )

  // Another layout, the one maximized back in it: the active chart, if
  // it's left out, is the 1st
  const chooseKind = (kind: LayoutKind) => {
    setMaximized(false)
    if (kind === layout.kind) return
    const next = setKind(layout, kind)
    if (next.active !== layout.active) putDrawingToolAway()
    setLayout(next)
  }

  // A chart closed from its menu: the others keep what they show, in the layout left
  const closeChartAt = (index: number) => {
    const closed = closeChart(layout, index)
    if (!closed) return
    const { order } = closed
    setLayout(closed.layout)
    setChartKeys((keys) => keysAfterClose(keys, order, index))
    setReports((before) => order.map((i) => before[i]))
    setMaximized(false)
    putDrawingToolAway()
    // What's asked of a chart by its index
    setArmed(null)
    bracketAsks.drop()
    setBracket((before) => {
      if (!before) return before
      const chart = order.indexOf(before.chart)
      return chart < 0 ? null : { ...before, chart }
    })
    setPlacedOpen((before) => {
      if (!before) return before
      const chart = order.indexOf(before.chart)
      return chart < 0 ? null : { ...before, chart }
    })
  }

  // A chart added from the menu or shortcut, with the launcher optional
  const addChartFrom = useCallback((index: number, openLauncher = true) => {
    const next = addChart(layout, index)
    if (!next) return
    // The interval the chart it comes from is on, which its config has only
    // once candles of it load (never, for a contract's)
    const report = reports[index]
    const interval = report && !report.failed ? report.requested.interval : layout.charts[index].interval
    setLayout(updateChart(next, next.active, { interval }))
    setMaximized(false)
    putDrawingToolAway()
    if (openLauncher) setLauncher('')
  }, [layout, reports, putDrawingToolAway])

  const keepSizes = useCallback((sizes: Sizes) => {
    setLayout((before) => ({ ...before, sizes }))
  }, [])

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
      !adding &&
      !settingsOpen &&
      intervalDialog === null &&
      !confirmRemoveAll &&
      openOrder === null &&
      closeList === null &&
      stopList === null &&
      !inTextField(event.target)
    // A liquidity layer of the active chart switched
    const toggle = (layer: 'map' | 'bubbles') =>
      setLayout((before) => {
        const liquidity = before.charts[before.active].liquidity
        return syncChange(before, before.active, {
          liquidity: { ...liquidity, [layer]: !liquidity[layer] },
        })
      })
    // No order is opened, moved or closed from a key while the charts show a replay
    const inReplay = (): boolean => {
      if (replayRef.current.chart === null) return false
      noticeMove('Not while replaying')
      return true
    }
    const onKey = (event: KeyboardEvent) => {
      // The replay's slider takes no text: its keys work over it
      const typing =
        inTextField(event.target) && !(event.target instanceof HTMLInputElement && event.target.type === 'range')
      if (REPLAY_TOGGLE.matches(event)) {
        event.preventDefault()
        if (!dialogOpen && !typing) toggleReplayRef.current()
        return
      }
      // The transport: not over a control, where Space and the arrows are its own, but the slider
      const transport =
        replayRef.current.chart !== null &&
        !dialogOpen &&
        !typing &&
        !(event.target instanceof HTMLSelectElement || event.target instanceof HTMLButtonElement)
      if (transport && REPLAY_PLAY.matches(event)) {
        event.preventDefault()
        replayRef.current.toggle()
        return
      }
      if (transport && (REPLAY_BACK.matches(event) || REPLAY_FORWARD.matches(event))) {
        event.preventDefault()
        replayRef.current.step(REPLAY_BACK.matches(event) ? -MINUTE : MINUTE)
        return
      }
      // Whatever else it does, Escape gives up on a Bracket not answered yet
      if (event.key === 'Escape') bracketAsks.drop()
      if (SETTINGS.matches(event)) {
        // The browser's own preferences, otherwise
        event.preventDefault()
        setLauncher(null)
        setAdding(false)
        setShortcutsOpen(false)
        setIntervalDialog(null)
        setConfirmRemoveAll(false)
        setOpenOrder(null)
        setCloseList(null)
        setStopList(null)
        setSettingsOpen((open) => !open)
      } else if (LAUNCHER.matches(event)) {
        event.preventDefault()
        setSettingsOpen(false)
        setShortcutsOpen(false)
        setIntervalDialog(null)
        setConfirmRemoveAll(false)
        setOpenOrder(null)
        setCloseList(null)
        setStopList(null)
        setAdding(false)
        setLauncher((query) => (query === null ? '' : null))
      } else if (SHORTCUTS_HELP.matches(event)) {
        event.preventDefault()
        setLauncher(null)
        setAdding(false)
        setSettingsOpen(false)
        setIntervalDialog(null)
        setConfirmRemoveAll(false)
        setOpenOrder(null)
        setCloseList(null)
        setStopList(null)
        setShortcutsOpen((open) => !open)
      } else if (ADD_CHART.matches(event)) {
        if (dialogOpen || typing) return
        event.preventDefault()
        if (!event.repeat) addChartFrom(active, false)
      } else if (
        OPEN_LONG.matches(event) ||
        OPEN_SHORT.matches(event) ||
        OPEN_CALL.matches(event) ||
        OPEN_PUT.matches(event) ||
        OPEN_LONG_AUTO.matches(event) ||
        OPEN_SHORT_AUTO.matches(event) ||
        OPEN_CALL_AUTO.matches(event) ||
        OPEN_PUT_AUTO.matches(event)
      ) {
        // Elsewhere they're the browser's: copy, print, save. With a text field
        // focused, a selection or a dialog open they stay so
        const free = opensFromKey({
          inTextField: inTextField(event.target),
          hasSelection: (window.getSelection()?.toString() ?? '') !== '',
          dialogOpen,
        })
        if (!free) return
        event.preventDefault()
        if (inReplay()) return
        const opens: [Shortcut, Shortcut, OpenKind][] = [
          [OPEN_LONG, OPEN_LONG_AUTO, 'long'],
          [OPEN_SHORT, OPEN_SHORT_AUTO, 'short'],
          [OPEN_CALL, OPEN_CALL_AUTO, 'call'],
          [OPEN_PUT, OPEN_PUT_AUTO, 'put'],
        ]
        const [, auto, kind] = opens.find(([manual, auto]) => manual.matches(event) || auto.matches(event))!
        const isAuto = auto.matches(event)
        if (activeSymbol === '') {
          noticeMove('Open a ticker in this chart first')
          return
        }
        openRef.current(kind, activeSymbol, isAuto)
      } else if (PLACE_STOP.matches(event) || PLACE_TAKE_PROFIT.matches(event) || PLACE_TRAIL.matches(event)) {
        // Nor does a Mac type ß, π or Í in the field focused
        event.preventDefault()
        if (dialogOpen || inTextField(event.target)) return
        if (inReplay()) return
        armRef.current(PLACE_STOP.matches(event) ? 'stop' : PLACE_TAKE_PROFIT.matches(event) ? 'take_profit' : 'trail')
      } else if (
        BREAK_EVEN_STOP.matches(event) ||
        CLOSE_ALL.matches(event) ||
        // On a control, Space is its own
        (CLOSE_HALF.matches(event) && !onControl(event.target)) ||
        CLOSE_PARTIAL.matches(event)
      ) {
        // A popup's Escape (marked handled) or a dialog's is not ours
        if (dialogOpen || popupsOpen.current > 0 || event.defaultPrevented || inTextField(event.target)) return
        const kind: 'close' | 'half' | 'partial' | 'be-stop' = CLOSE_ALL.matches(event)
          ? 'close'
          : BREAK_EVEN_STOP.matches(event)
            ? 'be-stop'
            : CLOSE_HALF.matches(event)
              ? 'half'
              : 'partial'
        event.preventDefault()
        if (inReplay()) return
        const target = contractTargets[active] ?? null
        const row = heldPosition(account, target, activeSymbol)
        if (kind !== 'be-stop') {
          // A close lists every holding (spec 61), on the active chart's
          if (!account?.available || account.stale) {
            noticeMove('Account data is not available')
            return
          }
          const percent = kind === 'close' ? 100 : kind === 'half' ? 50 : partialPercent(event)!
          const list = openCloseList(account.positions, row?.id ?? null, percent)
          if (list === null) noticeMove('No open positions')
          else setCloseList(list)
          return
        }
        if (row === null) {
          noticeMove(`No ${target?.name ?? (activeSymbol || 'ticker')} position to BE Stop`)
          return
        }
        const reason = account?.available ? breakEvenDisabled(row, account.orders) : null
        if (reason !== null) noticeMove(`BE Stop: ${reason}`)
        else setPositionAction({ row, kind })
      } else if (MAXIMIZE_CHART.matches(event)) {
        event.preventDefault()
        if (!dialogOpen && shownCount > 1) setMaximized((before) => !before)
      } else if (ACTIVATE_CHART.matches(event)) {
        // With a dialog open it types in it: ⌥2 and ⌥3 are @ and # on a
        // Spanish Mac. Elsewhere no Mac types ¡. One not shown does nothing;
        // maximized, the one asked for is
        if (dialogOpen) return
        event.preventDefault()
        const index = activatedChart(event)
        if (index !== null && index < shownCount) activate(index)
      } else if (RESET_VIEW.matches(event)) {
        // Nor does a Mac type ® in the field focused
        event.preventDefault()
        if (!dialogOpen) activeChart()?.resetView()
      } else if (
        // Escape discards a pending Bracket or Open (not one being sent). An
        // armed order bar, a drawing tool or a selected drawing take theirs first
        event.key === 'Escape' &&
        !event.repeat &&
        !event.shiftKey &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        (bracket !== null || placedOpen !== null) &&
        armed === null &&
        tool === 'cursor' &&
        selectedDrawing === null
      ) {
        if (dialogOpen || popupsOpen.current > 0 || event.defaultPrevented || inTextField(event.target)) return
        event.preventDefault()
        if (bracket && !bracket.pending.sending) setBracket(null)
        setPlacedOpen((before) => before && discardPlaced(before))
      } else if (LIQUIDITY_MAP.matches(event)) {
        // Nor does a Mac type ¬ in the field focused
        event.preventDefault()
        if (!dialogOpen) toggle('map')
      } else if (BUBBLES.matches(event)) {
        // Nor does a Mac type ∫ in the field focused
        event.preventDefault()
        if (!dialogOpen) toggle('bubbles')
      } else if (HIDE_OVERLAYS.matches(event)) {
        event.preventDefault()
        if (!dialogOpen) setOverlaysHidden((before) => !before)
      } else if (PREMARKET.matches(event)) {
        // Nor does a Mac type ´ in the field focused
        event.preventDefault()
        if (!dialogOpen) premarketRef.current()
      } else if (ACCOUNT.matches(event)) {
        // Nor does a Mac type å in the field focused
        event.preventDefault()
        if (!dialogOpen) toggleDrawer()
      } else if (JOURNAL.matches(event)) {
        // Nor does a Mac type ∆ in the field focused
        event.preventDefault()
        if (journalOpen) setJournalOpen(false)
        else if (!dialogOpen) setJournalOpen(true)
      } else if (LOGS.matches(event)) {
        // Nor does a Mac type ∂ in the field focused
        event.preventDefault()
        if (!dialogOpen) toggleLogs()
      } else if (WATCHLIST.matches(event)) {
        // Nor does a Mac type ∑ in the field focused
        event.preventDefault()
        if (!dialogOpen) toggleSidebar()
      } else if (WATCHLIST_ADD.matches(event)) {
        // Nor does a Mac type ∑ in the field focused
        event.preventDefault()
        if (!dialogOpen) {
          addActiveRef.current()
        }
      } else if (RECONNECT.matches(event)) {
        // Nor does a Mac type ç in the field focused
        event.preventDefault()
        if (!dialogOpen) reconnectRef.current()
      } else if (
        // With nothing pending they are letters, which open the launcher
        (TRANSMIT_PENDING.matches(event) || DISCARD_PENDING.matches(event)) &&
        (bracket !== null || placedOpen !== null) &&
        !dialogOpen &&
        popupsOpen.current === 0 &&
        !typing
      ) {
        // Marked handled by a chart whose leg is held
        if (event.defaultPrevented) return
        event.preventDefault()
        if (event.repeat || inReplay()) return
        if (TRANSMIT_PENDING.matches(event)) pendingKeysRef.current.transmit()
        else pendingKeysRef.current.discard()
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
  }, [
    launcher,
    adding,
    intervalDialog,
    confirmRemoveAll,
    openOrder,
    closeList,
    stopList,
    closeDialogOpen,
    activeSymbol,
    settingsOpen,
    dialogOpen,
    journalOpen,
    activeChart,
    addChartFrom,
    shownCount,
    activate,
    toggleDrawer,
    toggleSidebar,
    toggleLogs,
    contractTargets,
    active,
    account,
    noticeMove,
    bracket,
    placedOpen,
    armed,
    tool,
    selectedDrawing,
    bracketAsks,
  ])

  // Each ticker's drawings, asked for once it's on a chart (not on an
  // interval, session or profile change), and again when asked to. What
  // still waits to be saved is laid over them, and an answer a save outran
  // is asked again (DrawingsQueue.load)
  useAskEach(drawingKeys, drawingsReloads, (symbol, current) => {
    drawingsQueue.load(symbol).then(
      (shown) => {
        if (!current()) return
        setDrawingsOf((before) => ({ ...before, [symbol]: shown }))
        setDrawingsFailed((failed) => failed.filter((other) => other !== symbol))
      },
      () => {
        if (current()) {
          setDrawingsFailed((failed) => (failed.includes(symbol) ? failed : [...failed, symbol]))
        }
      },
    )
  })

  // The liquidity recorded of each ticker's session shown, once for all its
  // charts, asked for when either changes (not on an interval change) and
  // when IB or the backend is back. Without it the bubbles are the live ones
  useAskEach(recordedKeys, comebacks, (key, current) => {
    const { symbol, session } = ofSessionKey(key)
    fetchLiquidity(symbol, session ?? undefined).then(
      (answer) => {
        if (current()) setRecorded((before) => ({ ...before, [key]: answer }))
      },
      () => {},
    )
  })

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

  const drawingCreated = useCallback((id: string) => {
    setTool('cursor')
    setSelectedDrawing(id)
  }, [])

  // The executions of the session, asked for at the start and when the
  // backend or IB is back (the page may have missed some); laid under the ones heard since
  useEffect(() => {
    let current = true
    fetchFillMarks().then(
      (marks) => {
        if (!current) return
        setFillMarks((before) => {
          // The ones heard since may still be drawn; the rest are history
          const heard = new Set(before.map((mark) => mark.id))
          for (const mark of marks) if (!heard.has(mark.id)) entriesDone.add(mark.id)
          return marks.reduce(withMark, before)
        })
      },
      () => {},
    )
    return () => {
      current = false
    }
  }, [backendBacks, comebacks, entriesDone])

  // The backend back, or IB: what waits is sent again
  useEffect(() => {
    if (drawingsQueue.waiting.length > 0) void drawingsQueue.flush().then(flushed)
  }, [backendBacks, comebacks, drawingsQueue, flushed])

  // How sending what waits of the watchlist went: the notice while something
  // still does, and a change refused for good asks the list again
  const [watchlistReloads, setWatchlistReloads] = useState(0)
  const watchlistFlushed = useCallback((result: WatchlistFlush | null) => {
    if (result === null) return
    setWatchlistUnsaved(result.unsaved)
    if (result.refused.length > 0) {
      setWatchlistNotice(watchlistQueue.lastRefusal)
      setWatchlist((before) => withoutRefusedAdds(before, result))
      setWatchlistReloads((count) => count + 1)
    }
  }, [watchlistQueue])
  const changeWatchlist = useCallback(
    (change: WatchlistChange) => {
      setWatchlist((before) => withWatchlistPending(before, [change]))
      void watchlistQueue.add(change).then(watchlistFlushed)
    },
    [watchlistQueue, watchlistFlushed],
  )
  // A ticker chosen in the launcher's add mode: put last, the chart as it is;
  // one already there is ignored, and the 31st refused (the sidebar says so)
  const addToWatchlist = useCallback(
    (symbol: string) => {
      setWatchlistNotice(null)
      if (addOutcome(watchlist, symbol) !== 'add') return
      changeWatchlist({ type: 'add', symbol: symbol.trim().toUpperCase() })
    },
    [watchlist, changeWatchlist],
  )

  // The active chart's ticker added by its shortcut, with a toast of the outcome
  useEffect(() => {
    addActiveRef.current = () => {
      if (activeSymbol === '') {
        noticeMove('Open a ticker in this chart first')
        return
      }
      const outcome = addOutcome(watchlist, activeSymbol)
      addToWatchlist(activeSymbol)
      if (outcome === 'full') noticeMove('Watchlist full')
      else {
        noticeInfo(
          outcome === 'add' ? `Added ${activeSymbol} to watchlist` : `${activeSymbol} is already in the watchlist`,
        )
      }
    }
  }, [watchlist, activeSymbol, addToWatchlist, noticeMove, noticeInfo])

  // The list, asked for at the start and when the backend is back or a
  // change was refused, with what waits laid over; what waits is sent again
  useEffect(() => {
    let current = true
    watchlistQueue.load().then(
      (symbols) => {
        if (current) setWatchlist(symbols)
      },
      () => {},
    )
    if (watchlistQueue.waiting.length > 0) void watchlistQueue.flush().then(watchlistFlushed)
    return () => {
      current = false
    }
  }, [backendBacks, comebacks, watchlistReloads, watchlistQueue, watchlistFlushed])

  // What the chart at a place has, for the alerts and the companion
  const candlesOf = (index: number) => chartRefs.current[index]?.candles() ?? []
  const dailyOf = (index: number) => chartRefs.current[index]?.daily() ?? []
  const samplesOf = (index: number, symbol: string) => chartRefs.current[index]?.samples(symbol) ?? null
  // The alerts of the live data, of the tickers the charts show
  const {
    onPrice: alertOnPrice,
    onCandle: alertOnCandle,
    reset: resetAlerts,
  } = useAlerts({
    prefs: alertPrefs,
    // Paused while replaying: back to live, everything takes its baseline again
    status: replaying ? null : heard,
    charts: reports,
    configs: layout.charts,
    candlesOf,
    samplesOf,
    recorded: keptRecorded,
    tickers,
    loaded,
    drawingsOf,
    onAlert: noticeMarketAlert,
  })
  const companion = useCompanion({
    status: replaying ? null : heard,
    replaying,
    account,
    trails,
    charts: reports,
    configs: layout.charts,
    active,
    candlesOf,
    dailyOf,
    samplesOf,
    tickers,
    loaded,
    drawingsOf,
    onHolding: noticeAlert,
  })
  // The account's trades (spec 77), whose setups the detectors look for
  const tradingJournal = useTradingJournal(`${backendBacks} ${comebacks}`)
  // The setups its panel shows (spec 70), in the replay too
  const {
    setups,
    invalidated,
    states: cardStates,
    unconfirmed,
  } = useSetups({
    open: companionPanel.open,
    since: companion.since,
    onWakes: companion.onWakes,
    charts: reports,
    configs: layout.charts,
    candlesOf,
    dailyOf,
    samplesOf,
    drawingsOf,
    replay: replay.chart,
    cards: companion.cards,
    fills: fillMarks,
    account,
    trails,
    tickers,
    unchecked: tradingJournal.unchecked,
    trades: tradingJournal.journal?.trades ?? [],
    onTradeSetup: tradingJournal.detected,
  })
  // After the machine slept, or the page was out of sight a while, the charts
  // may have missed candles: load them again
  const onWake = useCallback(() => setComebacks((n) => n + 1), [])
  useWake(onWake)
  // What the price passed while the machine slept is no crossing
  useSleep(resetAlerts)

  // The market internals (spec 65), only while their panel is on the page (spec
  // 68), folded or not: those of the replay, of the active chart's past session
  // or of the one in progress. Asked for again when the backend or IB is back
  const marketSessionShown = panelSession({ replay: replay.chart?.session ?? null, chart: view.pastSession })
  const internalsWanted = misPrefs.shown && marketSessionShown === null
  const internals = useInternals(
    { live: internalsWanted, past: misPrefs.shown && marketSessionShown !== null ? [marketSessionShown] : [] },
    replay.chart,
    misPrefs.market,
    `${backendBacks} ${comebacks}`,
  )
  const marketSource = replay.chart
    ? internals.replay
    : marketSessionShown !== null
      ? internals.past.of(marketSessionShown)
      : internals.live

  // Each message goes to its ticker's data, a candle to the charts of its
  // ticker and interval
  const { status, market, outdated } = useBackendSocket(subscriptions, (message) => {
    if (reloadsCharts(message)) {
      // The settings in force changed (by this page, another or a retry): the charts load again
      setComebacks((n) => n + 1)
      refreshLimits()
    }
    else if (isOrderRejected(message)) {
      if (!shownByDialog(message, openSymbolRef.current))
        setToasts((shown) => toastsAfter(shown, rejectionToast(message)))
    } else if (isOrderDelayed(message)) {
      setToasts((shown) => toastsAfter(shown, delayToast(message)))
    } else if (isEntryCancelled(message)) {
      setToasts((shown) => toastsAfter(shown, entryCancelledToast(message)))
    } else if (isOrderFilled(message)) {
      const serial = fillSerial.current++
      setToasts((shown) => toastsAfter(shown, fillToast(message, serial)))
    }
    else if (message.type === 'fill_mark') {
      setFillMarks((before) => withMark(before, message.mark))
      companion.onFill(message.mark, message.executed)
    }
    // Straight to who draws them: the page isn't rendered again each second
    else if (message.type === 'internals') internals.live.receive(message)
    else if (message.type === 'logs') setLogEntries((before) => receiveLogs(before, message))
    else if (message.type === 'loaded') setLoadedState(loadedOf(message))
    else if (message.type === 'account') setAccount(message)
    else if (message.type === 'trading_journal') tradingJournal.refresh()
    else if (message.type === 'brake') setBrake(message)
    else if (message.type === 'brake_notice') {
      const serial = fillSerial.current++
      setToasts((shown) => toastsAfter(shown, brakeToast(message, serial)))
    }
    else if (message.type === 'trails') setTrails(message.trails)
    else if (message.type === 'trail_notice') {
      const serial = fillSerial.current++
      setToasts((shown) => toastsAfter(shown, trailToast(message, serial)))
    }
    else if (message.type === 'entry_quote') setEntryQuote(message)
    else if (message.type === 'chain_quotes') setChainQuotes(message)
    else if (message.type === 'candle') {
      candleListeners.send(message)
      alertOnCandle(message.symbol, message.interval)
    }
    else if (message.type === 'contract_spot') candleListeners.sendContract(message)
    else if (message.type === 'watchlist') {
      setQuotes(message.quotes)
      setQuotesStale(message.stale)
    }
    else {
      if (message.type === 'spot') {
        alertOnPrice(message.symbol, message.price)
      }
      setTickers((before) => receive(before, message))
    }
    // A dialog's watch, else the pending Open's shares
  }, sidebar.open, entryWatch ?? (placedOpen && { symbol: placedOpen.pending.symbol, con_id: null }), chainWatch ?? optionWatch(placedOpen?.pending ?? null), logsPanel.open, internalsWanted)
  useEffect(() => {
    if (status === 'no-backend') internals.live.backendGone()
  }, [status, internals])
  // The frontend's code changed under this page (its hot reload dead): it
  // reloads before it saves over what an up-to-date page kept, once the
  // drawings and the watchlist it still holds are saved
  useEffect(() => {
    if (!outdated) return
    const reload = () => {
      if (drawingsQueue.waiting.length === 0 && watchlistQueue.waiting.length === 0) window.location.reload()
      else {
        void drawingsQueue.flush()
        void watchlistQueue.flush()
      }
    }
    reload()
    const timer = window.setInterval(reload, 1000)
    return () => window.clearInterval(timer)
  }, [outdated, drawingsQueue, watchlistQueue])
  // The trading limits in effect are asked again each time /ws connects: the backend applies the
  // settings kept, with or without a page, so what was in force may have changed
  const previousStatus = useRef(status)
  useEffect(() => {
    const connected = previousStatus.current === 'no-backend' && status !== 'no-backend'
    previousStatus.current = status
    if (connected) refreshLimits()
  }, [status, refreshLimits])
  // And each time an Open is started: another page may have saved trading settings, which the
  // backend tells no page of
  const opening = openOrder !== null || placedOpen !== null
  useEffect(() => {
    if (opening) refreshLimits()
  }, [opening, refreshLimits])
  useEffect(() => {
    premarketRef.current = () => {
      // The environment's value is the base when nothing overrides it; without an answer, off
      const toggle = (env: Values | null) => void saveOverrides(toggledPremarket(env, settings))
      fetchSettings().then((answer) => toggle(answer.env), () => toggle(null))
    }
  }, [settings, saveOverrides])
  // Only with the backend up and IB down, once at a time; a failure shows
  // for a few seconds
  useEffect(() => {
    reconnectRef.current = () => {
      if (status !== 'ib-disconnected' || reconnecting === 'trying') return
      setReconnecting('trying')
      reconnectIb().then(
        (ib) => setReconnecting(ib === 'connected' ? 'idle' : 'failed'),
        () => setReconnecting('failed'),
      )
    }
  }, [status, reconnecting])
  useEffect(() => {
    if (reconnecting !== 'failed') return
    const timer = setTimeout(() => setReconnecting('idle'), 4000)
    return () => clearTimeout(timer)
  }, [reconnecting])
  // Without the backend what's shown is the last it said, stale
  const shownAccount =
    account?.available && status === 'no-backend' ? { ...account, stale: true } : account
  const pnlFlashes = usePnlFlash(shownAccount, pnlFlashPrefs)
  // IB, or the backend, back: the charts ask for their view again, to fill
  // the gap between the cache and the live candles, or to load what failed
  // without them. What's on screen stays while it loads
  const next = hear(
    heard,
    status,
    shownReports.some((report) => report.failed),
  )
  if (next.heard !== heard) {
    setHeard(next.heard)
    // The drawings need no IB: the backend back is enough, or IB back
    if (heard === 'no-backend') setBackendBacks((count) => count + 1)
    if ((heard === 'no-backend' || next.comesBack) && drawingsFailed.length > 0) {
      setDrawingsReloads((count) => count + 1)
    }
    if (next.comesBack) setComebacks((count) => count + 1)
  }

  // The drawings of the ticker the active chart shows: none while it loads,
  // nor until they have loaded, when the tools can't be used (removing all
  // would remove what isn't seen)
  const shownSymbol = view.shownSymbol
  const drawingKey = view.drawingKey
  const shownDrawings = drawingKey === null ? undefined : drawingsOf[drawingKey]
  const drawingsReady = shownDrawings !== undefined
  const removeSelectedDrawing = useCallback(() => {
    if (drawingKey === null || selectedDrawing === null) return
    // A locked drawing stays until it's unlocked
    const locked = shownDrawings?.find((drawing) => drawing.id === selectedDrawing)
    if (locked && isLocked(locked)) return
    changeDrawings({ type: 'delete', symbol: drawingKey, id: selectedDrawing })
    setSelectedDrawing(null)
  }, [drawingKey, shownDrawings, selectedDrawing, changeDrawings])

  // The drawing keys, with no dialog open: ⌥H (Alt+H) the horizontal line,
  // ⌥T (Alt+T) the trend line, ⌥⇧R the rectangle, ⌥⇧U and ⌥⇧D the long
  // and short positions; with no popup open either (Escape closes it
  // and does no more), Escape back to the cursor (a trend line half drawn
  // goes with its tool), or else nothing selected; Delete or Backspace,
  // outside a text field, removes the drawing selected
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const toolKey = HLINE_TOOL.matches(event)
        ? 'hline'
        : TREND_TOOL.matches(event)
          ? 'trend'
          : RECT_TOOL.matches(event)
            ? 'rect'
            : LONG_TOOL.matches(event)
              ? 'long'
              : SHORT_TOOL.matches(event)
                ? 'short'
                : null
      if (HIDE_DRAWINGS.matches(event)) {
        event.preventDefault()
        if (!dialogOpen) {
          if (!drawingsHidden) {
            // Nothing selected nor half drawn while they're hidden
            setTool('cursor')
            setSelectedDrawing(null)
          }
          setDrawingsHidden(!drawingsHidden)
        }
      } else if (toolKey) {
        // Nor does a Mac type ˙, † or ‰ (nor the positions' dead keys) in the field focused
        event.preventDefault()
        if (!dialogOpen && drawingsReady) {
          setTool(toolKey)
          setDrawingsHidden(false)
        }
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
  }, [dialogOpen, drawingsReady, drawingsHidden, tool, selectedDrawing, removeSelectedDrawing])

  // A ticker chosen in the launcher, loaded in the active chart; or in the
  // chart at index, which a click on a row picked
  const loadTicker = (ticker: Ticker, index = active) => {
    const symbol = ticker.symbol
    // A ticker replaces the contract the chart shows
    setLayout((before) => updateChart(before, index, { contract: null }))
    // Another ticker's drawings: none selected, nothing being drawn,
    // and asked for again: none of one seen before (they may have
    // changed since) until they come, the tools disabled meanwhile.
    // One a chart shows keeps its own, to come back if the next
    // fails, and on the charts that show it
    putDrawingToolAway()
    if (!shownReports.some((report) => report.loaded?.symbol === symbol)) {
      setDrawingsOf((before) => {
        const others = { ...before }
        delete others[symbol]
        return others
      })
    }
    setDrawingsFailed((failed) => failed.filter((other) => other !== symbol))
    setDrawingsReloads((count) => count + 1)
    chartRefs.current[index]?.load(ticker)
  }

  // An option shown in the active chart, with the drawing tool put away (the
  // contract's drawings are its own)
  const loadContract = (target: ContractTarget) => {
    putDrawingToolAway()
    setLayout((before) => updateChart(before, active, { contract: { ...target, over: before.charts[active].symbol } }))
  }

  // A row's ticker or contract in the active chart
  const loadInActive = (target: RowTarget) => {
    if (target.kind === 'ticker') loadTicker(typedTicker(target.symbol))
    else loadContract(target.contract)
  }

  // Its own chart: the one showing it made active, else it opens in an empty
  // one or in one the layout grows by; with no room, in the active one
  const openInOwnChart = (target: RowTarget) => {
    const chartSymbols = shownCharts.map((index) => {
      const report = reports[index]
      if (!report) return layout.charts[index].symbol
      // A ticker that failed leaves the chart showing the last one
      return (report.failed ? report.loaded?.symbol : undefined) ?? report.requested.symbol
    })
    const { how, index, layout: next } = destinationOf(layout, target, chartSymbols)
    if (how === 'replace') return loadInActive(target)
    if (index !== active) putDrawingToolAway()
    // Maximized, the chart shown is; one opened shows the grid
    if (how !== 'shown') setMaximized(false)
    // An added chart opens with the interval the active one is on, which its
    // config has only once candles of it load (never, for a contract's)
    const interval = view.failed ? activeConfig.interval : view.requested.interval
    setLayout(how === 'added' ? updateChart(next, index, { interval }) : next)
    // An added chart loads what its config has; the others are told
    if (target.kind === 'ticker') {
      // One showing it that never got to load tries again
      const retry = how === 'shown' && reports[index]?.failed && !reports[index]?.loaded
      if (how === 'empty' || retry) loadTicker(typedTicker(target.symbol), index)
    }
    // Not through loadTicker, which would end the contract
    else if (how === 'empty') chartRefs.current[index]?.load(typedTicker(target.contract.symbol))
  }

  // A row clicked, of the account or the watchlist: in the active chart, or
  // with ⌘ in its own
  const clickRow = (target: RowTarget, ownChart: boolean) =>
    ownChart ? openInOwnChart(target) : loadInActive(target)

  // The pending Bracket (spec 55, ADR 0022). What a chart shows, as the model reads it
  const chartShownAt = (index: number): ChartShown | null => {
    if (index >= shownCount) return null
    const report = reports[index]
    // A ticker that failed to load leaves the chart showing the last one
    const asked = report?.failed ? (report.loaded?.symbol ?? '') : report?.requested.symbol
    const contract = contractTargets[index] ?? null
    return {
      contract,
      symbol: asked ?? layout.charts[index].symbol,
      session: report && report.session !== report.latestSession ? report.session : null,
      future: report && !report.failed ? report.future : null,
      // By its drawings' key, as the report may still be of what the chart showed before
      failed: contract !== null && !!report?.failed && report.drawingKey === drawingKeyOf({ conId: contract.conId }),
    }
  }
  // It follows the account, and goes once its chart shows something else
  const settledBracket = bracket && settlePlaced(bracket, shownAccount, chartShownAt(bracket.chart))
  if (settledBracket !== bracket) setBracket(settledBracket)

  // Another active chart, or another instrument in it, and a Bracket not answered yet is dropped
  const activeShown = chartShownAt(active)
  const askedFrom = JSON.stringify([active, activeShown?.contract?.conId, activeShown?.symbol, activeShown?.session])
  useEffect(() => bracketAsks.see(askedFrom), [bracketAsks, askedFrom])

  const refuseBracket = (row: PositionRow, reason: string) =>
    noticeMove(openRefusalNotice(instrumentName(row), reason))

  // The backend's preview came: the Bracket goes on a chart showing the
  // instrument, else it is opened in the active one. `from`: the chart whose TP
  // or SL asked, null for the holding's row
  const openBracket = (row: PositionRow, preview: BracketPreview, from: number | null, legs: AskedLegs) => {
    if (sendingBracket.current) return
    const { pending, refusal, position } = openOnAccount(row, preview, shownAccount, loadRemembered(), legs)
    if (pending === null) return refuseBracket(row, refusal)
    const target = positionTarget(position!)
    if (target === null) return refuseBracket(row, 'it has no chart')
    const charts = shownCharts.map((index) => chartShownAt(index)!)
    // From a chart's TP or SL it goes on that chart, unless that moved on meanwhile
    if (from !== null && !(charts[from] && chartShows(pending, charts[from]))) return
    const found = from ?? chartFor(pending, charts, active)
    if (found === null && contractFailed(pending, charts)) return refuseBracket(row, 'its chart couldn’t load')
    // One thing pending at a time (spec 67)
    if (sendingOpen.current) return refuseBracket(row, 'an Open is being sent')
    setPlacedOpen(null)
    putDrawingToolAway()
    if (found === null) loadInActive(target)
    else activate(found)
    setBracket(
      found === null
        ? { pending, chart: active, arrived: false, from: charts[active] }
        : { pending, chart: found, arrived: true },
    )
  }
  const openBracketRef = useRef(openBracket)
  useEffect(() => {
    openBracketRef.current = openBracket
  })
  // Both legs for the holding's row; one, with where it was dropped, for a chart's TP or SL
  const startBracket = (
    row: PositionRow,
    legs: AskedLegs = { stop: null, take_profit: null },
    chart: number | null = null,
  ) => {
    if (replaying) return refuseBracket(row, 'not while replaying')
    if (sendingBracket.current) return refuseBracket(row, 'another is being sent')
    const asked = bracketAsks.ask(row.id, chart, legs)
    fetchBracket(row.id).then(
      (preview) => {
        if (bracketAsks.take(asked)) openBracketRef.current(row, preview, asked.chart, asked.legs)
      },
      (failure: unknown) => {
        if (bracketAsks.take(asked)) refuseBracket(row, reasonOf(failure))
      },
    )
  }

  // The entry line's TP and SL of the holding a chart shows (spec 55)
  const entryLegsOfChart = (index: number): EntryLegsOnChart | null => {
    const symbol = layout.charts[index]?.symbol ?? ''
    const position = heldPosition(shownAccount, contractTargets[index] ?? null, symbol)
    if (position === null || !shownAccount?.available) return null
    const { orders } = shownAccount
    const pending = bracket?.pending ?? null
    const kinds = entryKinds(position, orders, pending)
    if (kinds.length === 0) return null
    return {
      position,
      name: instrumentName(position),
      kinds,
      dragged: (kind, raw) => draggedLeg(position, orders, pending, kind, raw),
      onAdd: (kind, raw) => {
        if (pending?.id !== position.id) return startBracket(position, { [kind]: raw ?? null }, index)
        // Added to the one open, which is now on the chart it was added from
        bracketAsks.drop()
        const distances = loadRemembered()
        setBracket((before) =>
          before?.pending.id === position.id
            ? { pending: addLeg(before.pending, kind, distances, raw), chart: index, arrived: true }
            : before,
        )
      },
    }
  }

  // A change of the pending Bracket with this id, if it is still the one
  const changeBracket = useCallback((id: number, change: (pending: PendingBracket) => PendingBracket | null) => {
    setBracket((before) => {
      if (before === null || before.pending.id !== id) return before
      const pending = change(before.pending)
      if (pending === before.pending) return before
      return pending === null ? null : { ...before, pending }
    })
  }, [])

  // A single leg beside an order the holding has: how much it covers and what is resent
  const wanted = bracket ? pairingWanted(bracket.pending, shownAccount) : null
  const wantedKey = wanted ? `${wanted.id}|${wanted.key}|${wanted.price}|${wanted.last}` : null
  useEffect(() => {
    if (!wanted) return
    const { id, kind, price, key } = wanted
    const failed = (reason: string) => changeBracket(id, (pending) => pairingFailed(pending, wanted, reason))
    fetchProtect(id, kind, price).then(
      (preview) => {
        if (preview.eligible) changeBracket(id, (pending) => withPairing(pending, key, preview))
        else failed(preview.reason ?? 'not possible')
      },
      (failure: unknown) => failed(reasonOf(failure)),
    )
    // Asked again only for another leg, price, market or other orders
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantedKey, changeBracket])

  // LIVE's confirmation expires
  const armedAt = bracket?.pending.confirming ?? null
  useEffect(() => {
    if (armedAt === null) return
    const timer = setTimeout(
      () => setBracket((before) => before && { ...before, pending: disarm(before.pending) }),
      armedAt + CONFIRM_FOR_MS - performance.now(),
    )
    return () => clearTimeout(timer)
  }, [armedAt])

  const transmitBracket = (click: Click) => {
    if (!bracket || sendingBracket.current || !shownAccount?.available) return
    bracketAsks.drop()
    const { pending, send, keep } = transmit(bracket.pending, shownAccount, shownAccount.mode, click)
    if (pending === bracket.pending) return
    setBracket({ ...bracket, pending })
    // LIVE's first click
    if (send === null) return
    sendingBracket.current = true
    // Kept as sent: a stop may be placed and its take profit then refused
    rememberDistances(pending.option, keep, pending.tick !== undefined)
    const sent = send.to === 'bracket' ? placeBracket(send.id, send.body) : protectOrder(send.id, send.body)
    sent.then(
      (done) => {
        sendingBracket.current = false
        changeBracket(pending.id, () => null)
        noticeInfo(done.notice)
      },
      (failure: unknown) => {
        sendingBracket.current = false
        noticeMove(bracketFailureNotice(pending, reasonOf(failure)))
        // Still there to try again; the account's news apply to it from now
        changeBracket(pending.id, (current) => sendFailed(current, null))
      },
    )
  }

  // The user working on the pending Bracket has moved on from one not answered yet
  const workOnBracket = (id: number, change: (pending: PendingBracket) => PendingBracket | null) => {
    bracketAsks.drop()
    changeBracket(id, change)
  }

  const bracketOnChart: BracketOnChart | null = bracket && {
    pending: bracket.pending,
    bar: transmitBar(bracket.pending, shownAccount),
    mode: shownAccount?.available ? shownAccount.mode : null,
    onDrag: (id: number, kind: LegKind, raw: number) => workOnBracket(id, (pending) => dragLeg(pending, kind, raw)),
    onRemove: (id: number, kind: LegKind) => workOnBracket(id, (pending) => removeLeg(pending, kind)),
    onTransmit: transmitBracket,
    onDiscard: () => workOnBracket(bracket.pending.id, (pending) => (pending.sending ? pending : null)),
  }

  // Puts a pending Open on the chart it is started from, in the place of whatever was pending
  const placePending = (pending: PendingOpen, index: number, from: ChartShown, arrived: boolean) => {
    bracketAsks.drop()
    setBracket(null)
    const watched = placedOpen?.pending.symbol ?? null
    setEntryQuote((quote) => quoteAfterStart(quote, watched, pending.symbol))
    // An option's lines are born at the price heard: never at one left from before
    const watchedChain = optionWatch(placedOpen?.pending ?? null)?.symbol ?? null
    setChainQuotes((chain) => quoteAfterStart(chain, watchedChain, pending.symbol))
    putDrawingToolAway()
    openSerial.current += 1
    // Below zero, apart from the con_id a pending Bracket goes by
    setPlacedOpen({ id: -openSerial.current, pending, chart: index, arrived, ...(arrived ? {} : { from }) })
  }

  // The same from a drawn position (spec 75), on the live chart of its ticker, whose button asked
  const enterDrawn = (index: number, symbol: string, drawing: Position, instrument: EnterWith) => {
    if (sendingOpen.current) return noticeMove('Not while an Open is being sent')
    if (sendingBracket.current) return noticeMove('Not while a Bracket is being sent')
    const from = chartShownAt(index)
    if (!from) return
    const side = drawing.kind
    const option = instrument === 'option'
    if (option && openTickets.manualContract) {
      setPlacedOpen((before) => before && discardPlaced(before))
      setOpenOrder({ kind: side === 'long' ? 'call' : 'put', symbol, auto: false, drawn: drawnPricesOf(drawing) })
      return
    }
    const pending = newPendingOpen({ symbol, side, needsStop: false, distances: loadRemembered(), drawn: drawing, option })
    placePending(pending, index, from, true)
  }

  // The pending Open (spec 67). Started from Open Long / Short on the active
  // chart, on its ticker's latest session, or from Buy Call / Put on their
  // underlying's (spec 79); the dialog otherwise, and for the auto shortcuts. Either replaces what was pending
  const startOpen = (kind: OpenKind, symbol: string, auto: boolean) => {
    // Index futures alone are traded, and not their options (spec 72)
    const future = isContinuous(symbol)
    const option = kind === 'call' || kind === 'put'
    const refusal = future ? futureOpenRefusal(symbol, option) : null
    if (refusal) return noticeMove(refusal)
    const ticket = future ? openTickets.futures : option ? openTickets.options : openTickets.shares
    if (auto || !ticket.onChart) {
      setPlacedOpen((before) => before && discardPlaced(before))
      setOpenOrder({ kind, symbol, auto })
      return
    }
    if (sendingOpen.current) return noticeMove('Not while an Open is being sent')
    if (sendingBracket.current) return noticeMove('Not while a Bracket is being sent')
    if (view.failed) return noticeMove(`${symbol} couldn’t load`)
    const pending = newPendingOpen({ symbol, side: sideOf(kind), needsStop: ticket.needsStop, distances: loadRemembered(), option })
    const from = chartShownAt(active)!
    const arrived = chartShows(instrumentOf(pending), from)
    if (!arrived) {
      if (from.contract) loadTicker(typedTicker(symbol))
      else activeChart()?.showSession(view.latestSession)
    }
    placePending(pending, active, from, arrived)
  }
  useEffect(() => {
    openRef.current = startOpen
  })

  // An option's prices are its drawing's, or come with its chain's quotes
  const openWatched = placedOpen && !placedOpen.pending.option ? placedOpen.pending.symbol : null
  // It follows the quote and the account, and goes once its chart shows something else
  const openQuote =
    openWatched !== null && quoteIsOf(entryQuote, { symbol: openWatched, con_id: null }) ? entryQuote : null
  // What the preview is asked under: the settings (saved here or by another page, and whether
  // the backend has them), the market's session and the backend's connection
  const previewBasis = JSON.stringify([settings, settingsUnsaved, marketSession, status])
  // One of a drawn position follows it, while it is dragged too, and goes with it
  const followDrawing = (placed: NonNullable<typeof placedOpen>) => {
    const { pending } = placed
    const drawings = drawingsOf[pending.symbol]
    if (!pending.drawn || !drawings) return placed
    const { id } = pending.drawn
    const drawing = draggedDrawing?.id === id ? draggedDrawing : drawings.find((other) => other.id === id)
    const followed = drawnFollows(pending, drawing as Position | undefined)
    if (followed === pending) return placed
    return followed && { ...placed, pending: followed }
  }
  const drawnOpen = placedOpen && followDrawing(placedOpen)
  // An option bought now follows its underlying and its contract's quote (spec 79)
  const optionOpen = drawnOpen && withChainQuotes(drawnOpen.pending, chainQuotes)
  const followedOpen =
    drawnOpen && optionOpen && optionOpen.pending !== drawnOpen.pending
      ? { ...drawnOpen, pending: optionOpen.pending }
      : drawnOpen
  const settledOpen =
    followedOpen &&
    settlePlacedOpen(
      followedOpen,
      optionOpen?.spot ?? livePrice(followedOpen.pending.side, openQuote),
      shownAccount,
      chartShownAt(followedOpen.chart),
      previewBasis,
    )
  if (settledOpen !== placedOpen) setPlacedOpen(settledOpen)

  // A change of the pending Open with this id, if it is still the one
  const changeOpen = useCallback((id: number, change: (pending: PendingOpen) => PendingOpen | null) => {
    setPlacedOpen((before) => {
      if (before === null || before.id !== id) return before
      const pending = change(before.pending)
      if (pending === before.pending) return before
      return pending === null ? null : { ...before, pending }
    })
  }, [])

  // The backend's preview of it, asked again for other legs or another basis, with IB back and
  // every so often
  // Not while its drawing is dragged: it is asked once, for where it is let go
  const previewAsked =
    placedOpen && !placedOpen.pending.sending && !(placedOpen.pending.drawn && draggedDrawing)
      ? previewWanted(placedOpen.pending)
      : null
  const previewKey =
    previewAsked && shownAccount?.available && !shownAccount.stale
      ? `${placedOpen!.id}|${placedOpen!.pending.basis}|${JSON.stringify(previewAsked)}`
      : null
  useEffect(() => {
    if (previewKey === null) return
    const [id, asked, basis] = [placedOpen!.id, previewAsked!, placedOpen!.pending.basis]
    return pollPreview(
      () => previewOpen(asked),
      (preview) => changeOpen(id, (pending) => withPreview(pending, asked, preview, basis)),
      (failure) => changeOpen(id, (pending) => previewFailed(pending, asked, reasonOf(failure), basis)),
    )
    // Started again only for another request or basis
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewKey, changeOpen])

  // LIVE's confirmation expires
  const openArmedAt = placedOpen?.pending.confirming ?? null
  useEffect(() => {
    if (openArmedAt === null) return
    const timer = setTimeout(
      () => setPlacedOpen((before) => before && { ...before, pending: disarmOpen(before.pending) }),
      openArmedAt + CONFIRM_FOR_MS - performance.now(),
    )
    return () => clearTimeout(timer)
  }, [openArmedAt])

  const transmitPlacedOpen = (click: Click) => {
    if (!placedOpen || sendingOpen.current || !shownAccount?.available) return
    const { id } = placedOpen
    const { pending, send } = transmitOpen(placedOpen.pending, shownAccount, shownAccount.mode, click)
    if (pending === placedOpen.pending) return
    setPlacedOpen({ ...placedOpen, pending })
    // LIVE's first click
    if (send === null) return
    sendingOpen.current = true
    placeOpen(send).then(
      () => {
        sendingOpen.current = false
        const distances = sentDistances(pending)
        if (distances) rememberUnderlying(distances)
        changeOpen(id, () => null)
      },
      (failure: unknown) => {
        sendingOpen.current = false
        noticeMove(openFailureNotice(pending, reasonOf(failure)))
        // Still there to try again, unless it was sent
        changeOpen(id, (before) => openSendFailed(before, sentReasonOf(failure)))
      },
    )
  }

  // The drawings whose entry waits at IB
  const waiting = useMemo(() => waitingDrawings(account), [account])

  const openOnChart: OpenOnChart | null = placedOpen && {
    id: placedOpen.id,
    pending: placedOpen.pending,
    account: shownAccount,
    mode: shownAccount?.available ? shownAccount.mode : null,
    quote: optionOpen?.quote ?? openQuote,
    session: marketSession,
    onDrag: (id: number, kind: LegKind, raw: number) => changeOpen(id, (pending) => dragOpenLeg(pending, kind, raw)),
    onRemove: (id: number, kind: LegKind) => changeOpen(id, (pending) => removeOpenLeg(pending, kind)),
    onAdd: (kind: LegKind, raw?: number) =>
      changeOpen(placedOpen.id, (pending) =>
        raw === undefined ? addOpenLeg(pending, kind) : legAt(pending, kind, raw),
      ),
    onQuantity: (quantity: number | null) => changeOpen(placedOpen.id, (pending) => setQuantity(pending, quantity)),
    onTransmit: transmitPlacedOpen,
    onDiscard: () => changeOpen(placedOpen.id, discardOpen),
    onDrawingDrag: setDraggedDrawing,
  }

  // The shortcuts of what is pending: Transmit sends at once, in LIVE too (ADR
  // 0035), but only what is on screen; discarding is the ✕'s
  useEffect(() => {
    pendingKeysRef.current = {
      transmit: () => {
        const on = bracket ?? placedOpen
        if (on === null || on.pending.sending) return
        const visible = (!maximized || on.chart === active) && chartRefs.current[on.chart]?.drawsPending()
        if (!visible) return noticeMove('Not sent: the order previewed is not on screen')
        const bar =
          bracketOnChart?.bar ??
          openBar(placedOpen!.pending, { account: shownAccount, mode: openOnChart!.mode, quote: openQuote })
        if (bar.reason !== null) return noticeMove(`Not sent: ${bar.reason}`)
        const click: Click = { at: performance.now(), detail: 1, confirmed: true }
        if (bracket) transmitBracket(click)
        else transmitPlacedOpen(click)
      },
      discard: () => (bracketOnChart ?? openOnChart)?.onDiscard(),
    }
  })

  // (the active chart's contract, whose name is the top bar's, is `activeContract` above)

  return (
    <div className="app">
      {/* Its popups say when they're open */}
      <PopupReport value={reportPopup}>
        <TopBar
          layoutKind={layout.kind}
          onLayoutKind={chooseKind}
          onMarketSession={setMarketSession}
          sync={layout.sync}
          onSync={chooseSync}
          symbol={activeContract?.name ?? view.requested.symbol}
          future={activeContract === null && isContinuous(view.requested.symbol)}
          latestSession={view.latestSession}
          session={view.session}
          recordedSessions={view.recordedSessions}
          profileLabels={view.profileLabels}
          profileLabel={view.profileLabel}
          interval={view.requested.interval}
          metric={activeConfig.metric}
          gexLayers={activeConfig.gex}
          dtes={view.dtes}
          layers={activeConfig.liquidity}
          indicatorLayers={activeConfig.indicators}
          rvolMode={activeConfig.rvolMode}
          orMinutes={activeConfig.orMinutes}
          atrPercents={activeConfig.atrPercents}
          maSources={activeConfig.maSources}
          marketOpen={misPrefs.shown}
          onMarket={() => setMisPrefs((before) => ({ ...before, shown: !before.shown }))}
          fillMarks={activeConfig.fillMarks}
          indicatorStatuses={view.indicatorStatuses}
          theme={theme}
          price={activeContract === null ? (tickers[view.shownSymbol ?? '']?.spot ?? null) : null}
          watchlistOpen={sidebar.open}
          onWatchlist={toggleSidebar}
          onJournal={() => setJournalOpen(true)}
          themeSide={themeSide}
          onToggleTheme={toggleTheme}
          onSettings={() => setSettingsOpen(true)}
          onTrade={(kind) => {
            // As its shortcut does (never the unconfirmed one)
            if (replaying) return noticeMove('Not while replaying a session')
            if (activeSymbol === '') return noticeMove('Open a ticker in this chart first')
            openRef.current(kind, activeSymbol, false)
          }}
          drawingsUnsaved={drawingsUnsaved}
          watchlistUnsaved={watchlistUnsaved}
          settingsUnsaved={settingsUnsaved}
          prefsUnsaved={prefsUnsaved}
          status={status}
          reconnecting={reconnecting}
          onReconnect={() => reconnectRef.current()}
          onLauncher={() => setLauncher('')}
          onSession={(date) => (replaying ? replay.enter(date) : activeChart()?.showSession(date))}
          replaying={replaying}
          onReplay={toggleReplay}
          onProfile={(label) => activeChart()?.showProfile(label)}
          onInterval={applyInterval}
          onMetric={({ metric, composite, off }) =>
            changeActive({ metric, gex: { ...activeConfig.gex, composite, metricOff: off } })
          }
          onGexLayers={(gex) => changeActive({ gex })}
          onLayers={(liquidity) => changeActive({ liquidity })}
          onIndicatorLayers={(indicators) => changeActive({ indicators })}
          onRvolMode={(rvolMode) => changeActive({ rvolMode })}
          onOrMinutes={(orMinutes) => changeActive({ orMinutes })}
          onAtrPercents={(atrPercents) => changeActive({ atrPercents })}
          onMaSource={(id, source) => changeActive({ maSources: { ...activeConfig.maSources, [id]: source } })}
          onFillMarks={(fillMarks) => changeActive({ fillMarks })}
          alertPrefs={alertPrefs}
          alertNeeds={{
            gex: view.dtes.length > 0,
            liquidity: isLoaded(loaded, view.shownSymbol ?? '', 'liquidity'),
          }}
          onAlertPrefs={chooseAlertPrefs}
          companionOpen={companionPanel.open}
          onCompanion={() => setCompanionPanel((before) => ({ ...before, open: !before.open }))}
        />
      </PopupReport>
      {launcher !== null && (
        <TickerLauncher
          initialQuery={launcher}
          recents={recents}
          onClose={() => setLauncher(null)}
          onLoad={(ticker) => {
            setLauncher(null)
            loadTicker(ticker)
          }}
        />
      )}
      {adding && (
        <TickerLauncher
          initialQuery=""
          recents={recents}
          mode="add"
          onClose={() => setAdding(false)}
          onLoad={(ticker) => {
            setAdding(false)
            addToWatchlist(ticker.symbol)
          }}
        />
      )}
      {settingsOpen && (
        <SettingsDialog
          overrides={settings}
          brake={brake}
          alertPrefs={alertPrefs}
          onAlertSaid={(tone, voice) => chooseAlertPrefs({ ...alertPrefs, tone, voice })}
          toastPrefs={toastPrefs}
          onToastPrefs={chooseToastPrefs}
          pnlFlashPrefs={pnlFlashPrefs}
          onPnlFlashPrefs={choosePnlFlashPrefs}
          voice={companionPanel.voice}
          onVoice={(voice) => setCompanionPanel((before) => ({ ...before, voice }))}
          autoRead={companionPanel.autoRead}
          onAutoRead={(autoRead) => setCompanionPanel((before) => ({ ...before, autoRead }))}
          theme={theme}
          themePair={themePair}
          onSideTheme={chooseSideTheme}
          chartColors={chartColors}
          onChartColors={chooseChartColors}
          font={font}
          onFont={chooseFont}
          onClose={() => setSettingsOpen(false)}
          onSave={saveOverrides}
        />
      )}
      <ToastStack toasts={toasts} prefs={toastPrefs} onDismiss={dismissToast} />
      {shortcutsOpen && <ShortcutsHelp onClose={() => setShortcutsOpen(false)} />}
      {playbookOpen && <PlaybookDialog onClose={() => setPlaybookOpen(false)} />}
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
      {openOrder !== null && (
        <OpenDialog
          symbol={openOrder.symbol}
          kind={openOrder.kind}
          auto={openOrder.auto}
          drawn={openOrder.drawn}
          mode={account?.available ? account.mode : null}
          riskSet={
            (openOrder.kind === 'call' || openOrder.kind === 'put'
              ? limits?.optionsRisk
              : isContinuous(openOrder.symbol)
                ? limits?.futuresRisk
                : limits?.sharesRisk) != null
          }
          onClose={() => setOpenOrder(null)}
          quote={entryQuote}
          spot={tickers[openOrder.symbol]?.spot ?? null}
          onWatch={watchEntry}
          chainQuotes={chainQuotes}
          onWatchChain={watchChain}
        />
      )}
      {orderAsk !== null && (
        <ConfirmDialog
          question={moveQuestion(orderAsk.line, orderAsk.price)}
          confirm="Move"
          detail={
            <p className="close-detail">
              <span className="account-mode account-mode-live">LIVE</span> Only the price changes
            </p>
          }
          onCancel={() => {
            setOrderPending((before) => withoutMove(before, orderAsk.line.id))
            setOrderAsk(null)
          }}
          onConfirm={() => {
            const { line, price } = orderAsk
            setOrderAsk(null)
            void sendMove(line, price)
          }}
        />
      )}
      {cancelAsk !== null && (
        <CancelOrderDialog
          rows={cancelAsk.rows}
          target={cancelAsk.target}
          onDone={() => setCancelAsk(null)}
          onCancel={() => setCancelAsk(null)}
        />
      )}
      {resizing !== null && account?.available && (
        <QuantityDialog
          resize={resizing}
          mode={account.mode}
          onDone={() => setQuantityAsk(null)}
          onCancel={() => setQuantityAsk(null)}
        />
      )}
      {openedTrail && openedHolding && account?.available && (
        <TrailDialog
          key={openedTrail.con_id}
          trail={openedTrail}
          name={instrumentName(openedHolding)}
          quantity={openedHolding.qty}
          mode={account.mode}
          session={marketSession}
          onNotice={noticeInfo}
          onClose={() => setTrailOpen(null)}
        />
      )}
      {protectAsk !== null && (
        <ConfirmDialog
          question={protectQuestion(protectAsk.request, protectAsk.protection)}
          confirm={protectConfirm(protectAsk.request.kind)}
          detail={
            <p className="close-detail">
              <span className="account-mode account-mode-live">LIVE</span> {protectAsk.detail}
            </p>
          }
          onCancel={() => setProtectAsk(null)}
          onConfirm={() => {
            const { request, protection, trail } = protectAsk
            setProtectAsk(null)
            void sendProtect(request, protection, trail)
          }}
        />
      )}
      {confirmRemoveAll && drawingKey !== null && (
        <ConfirmDialog
          question={`Remove all drawings of ${activeContract?.name ?? shownSymbol}?`}
          confirm="Remove"
          onCancel={() => setConfirmRemoveAll(false)}
          onConfirm={() => {
            setConfirmRemoveAll(false)
            setSelectedDrawing(null)
            setTool('cursor')
            changeDrawings({ type: 'clear', symbol: drawingKey })
          }}
        />
      )}
      <div className="app-body">
      <div className="app-main">
      <main className="chart-area">
        <DrawingToolbar
          tool={tool}
          hasDrawings={(shownDrawings?.length ?? 0) > 0}
          disabled={!drawingsReady}
          onTool={(next) => {
            setTool(next)
            if (next !== 'cursor') setDrawingsHidden(false)
          }}
          hidden={drawingsHidden}
          onToggleHidden={() => {
            if (!drawingsHidden) {
              setTool('cursor')
              setSelectedDrawing(null)
            }
            setDrawingsHidden(!drawingsHidden)
          }}
          onRemoveAll={() => setConfirmRemoveAll(true)}
        />
        <LayoutGrid
          layout={layout}
          keys={chartKeys}
          maximized={maximized}
          labels={shownCharts.map((index) => {
            const asked = reports[index]?.requested ?? layout.charts[index]
            return `Chart ${index + 1}: ${asked.symbol === '' ? 'empty' : `${asked.symbol} ${asked.interval}`}`
          })}
          onActivate={activate}
          onToggleMaximize={toggleMaximize}
          onSizes={keepSizes}
        >
          {(index) => {
            const config = layout.charts[index]
            // The drawing tools and the selection are the active chart's
            const isActive = index === active
            return (
              <ChartView
                key={chartKeys[index]}
                ref={(handle) => {
                  chartRefs.current[index] = handle
                }}
                index={index}
                config={config}
                theme={theme}
                chartColors={chartColors}
                font={font}
                initialTicker={
                  recents.find((ticker) => ticker.symbol === config.symbol) ??
                  typedTicker(config.symbol)
                }
                tickers={keptTickers}
                candleListeners={candleListeners}
                crosshairs={crosshairs}
                recorded={keptRecorded}
                drawingsOf={keptDrawings}
                drawingsFailed={drawingsFailed}
                drawingsHidden={drawingsHidden}
                overlaysHidden={overlaysHidden}
                status={status}
                market={market}
                replay={replay.chart}
                comebacks={comebacks}
                wantsDaily={companion.on || companionPanel.open}
                tool={isActive ? tool : 'cursor'}
                selectedDrawing={isActive ? selectedDrawing : null}
                contract={contractTargets[index] ?? null}
                contractClosed={
                  contractTargets[index] != null && positionClosed(contractTargets[index], account)
                }
                orderLines={linesOfChart(index)}
                entry={heldEntry(contractTargets[index] ?? null, layout.charts[index]?.symbol ?? '', account)}
                orderPending={waitingMove}
                fillMarks={fillMarks}
                pnlFlashes={pnlFlashes}
                trails={trails}
                entriesDone={entriesDone}
                onOrderMove={dropOrder}
                onOrderRejected={rejectOrder}
                onOrderCancel={cancelOrderLine}
                onOrderResize={resizeOrderLine}
                onTrailOpen={openTrail}
                orderCancellable={cancellable(account)}
                protect={isActive ? armedOnActive : null}
                onProtect={placeProtect}
                onProtectRefused={noticeMove}
                onProtectCancel={() => setArmed(null)}
                bracket={bracket?.chart === index ? bracketOnChart : null}
                open={placedOpen?.chart === index ? openOnChart : null}
                entryLegs={entryLegsOfChart(index)}
                maximize={
                  shownCount > 1
                    ? {
                        maximized: maximized && isActive,
                        // A press on it activates it first: it's the one
                        onToggle: () => setMaximized((before) => !before),
                      }
                    : null
                }
                onReport={reportChart}
                onLoaded={chartLoaded}
                onLiveProfile={liveProfile}
                loaded={loaded}
                onToggleLoaded={toggleLoaded}
                onDrawingChange={changeDrawings}
                onDrawingCreated={drawingCreated}
                onDrawingSelect={setSelectedDrawing}
                waitingDrawings={waiting}
                onEnterDrawn={enterDrawn}
                onRemoveAllDrawings={() => setConfirmRemoveAll(true)}
                onAdd={shownCount < MAX_CHARTS ? addChartFrom : null}
                onClose={shownCount > 1 ? closeChartAt : null}
              />
            )
          }}
        </LayoutGrid>
      </main>
      {misPrefs.shown && (
        <MarketPanel
          source={marketSource}
          session={marketSessionShown}
          prefs={misPrefs}
          onPrefs={setMisPrefs}
          crosshairs={crosshairs}
          theme={theme}
          font={font}
        />
      )}
      {replay.chart && (
        <ReplayBar
          session={replay.chart.session}
          clock={replay.clock}
          bounds={replay.bounds}
          playing={replay.playing}
          speed={replay.speed}
          loading={replay.loading}
          errors={replay.errors}
          onToggle={replay.toggle}
          onStep={replay.step}
          onSeek={replay.seek}
          onSpeed={replay.setSpeed}
          onExit={replay.exit}
        />
      )}
      <AccountDrawer
        account={shownAccount}
        pnlFlashes={pnlFlashes}
        state={drawer}
        limits={limits}
        brake={brake}
        onToggle={toggleDrawer}
        onHeight={(height) => setDrawer((before) => ({ ...before, height }))}
        onArrange={setDrawer}
        onLoad={(symbol, ownChart) => clickRow({ kind: 'ticker', symbol }, ownChart)}
        onLoadContract={(contract, ownChart) => clickRow({ kind: 'contract', contract }, ownChart)}
        onClosing={setCloseDialogOpen}
        trails={trails}
        positionTabs={positionTabs}
        onPositionTabs={setPositionTabs}
        onTabDialog={setTabDialogOpen}
        onJournal={() => setJournalOpen(true)}
        onPositionAction={(action) =>
          action.kind === 'bracket' ? startBracket(action.row) : setPositionAction(action)
        }
      />
      {positionAction !== null && account?.available && (
        positionAction.kind === 'close' || positionAction.kind === 'half' ? (
          <CloseDialog
            position={positionAction.row}
            percent={positionAction.kind === 'half' ? 50 : 100}
            mode={account.mode}
            session={marketSession}
            onDone={(notice) => {
              setPositionAction(null)
              if (notice) noticeMove(notice)
            }}
            onCancel={() => setPositionAction(null)}
          />
        ) : (
          <BreakEvenDialog
            kind={positionAction.kind === 'be-stop' ? 'stop' : 'trail'}
            position={positionAction.row}
            mode={account.mode}
            onDone={() => setPositionAction(null)}
            onCancel={() => setPositionAction(null)}
          />
        )
      )}
      {stopList !== null && (
        <StopListDialog
          list={stopList}
          symbol={stopList.symbol}
          kind={stopList.kind}
          account={account}
          onChange={(list) => setStopList({ ...list, symbol: stopList.symbol, kind: stopList.kind })}
          onChoose={(row) => {
            setStopList(null)
            arm(stopList.kind, row.sec_type === 'OPT' ? row.id : undefined)
          }}
          onClose={() => setStopList(null)}
        />
      )}
      {journalOpen && (
        <JournalDialog
          journal={tradingJournal.journal}
          error={tradingJournal.error}
          theme={theme}
          font={font}
          onSetup={tradingJournal.choose}
          onLoad={(target, ownChart) => {
            setJournalOpen(false)
            clickRow(target, ownChart)
          }}
          onClose={() => setJournalOpen(false)}
        />
      )}
      {closeList !== null && (
        <CloseListDialog
          list={closeList}
          account={account}
          onChange={setCloseList}
          session={marketSession}
          onNotice={noticeMove}
          onClose={() => setCloseList(null)}
        />
      )}
      </div>
      {sidebar.open && (
        <WatchlistSidebar
          symbols={watchlist}
          quotes={quotes}
          stale={isStale(quotesStale, status)}
          active={shownSymbol}
          width={sidebar.width}
          onLoad={(symbol, ownChart) => clickRow({ kind: 'ticker', symbol }, ownChart)}
          onAdd={() => {
            setShortcutsOpen(false)
            setLauncher(null)
            setIntervalDialog(null)
            setConfirmRemoveAll(false)
            setOpenOrder(null)
            setAdding(true)
          }}
          notice={watchlistNotice}
          onRemove={(symbol) => changeWatchlist({ type: 'remove', symbol })}
          onMove={(symbol, position) => changeWatchlist({ type: 'move', symbol, position })}
          onWidth={(width) => setSidebar((before) => ({ ...before, width }))}
        />
      )}
      {companionPanel.open && (
        <CompanionPanel
          voice={companionPanel.voice}
          autoRead={companionPanel.autoRead}
          width={companionPanel.width}
          onWidth={(width) => setCompanionPanel((before) => ({ ...before, width }))}
          on={companion.on}
          symbol={companion.symbol}
          watching={companion.watching}
          asking={companion.asking}
          error={companion.error}
          paused={companion.paused}
          spent={companion.spent}
          cards={companion.cards}
          calls={companion.calls}
          setups={setups}
          invalidated={invalidated}
          unconfirmed={unconfirmed}
          states={cardStates}
          onMark={companion.mark}
          onOn={companion.setOn}
          onAnalyze={() => void companion.analyzeNow()}
          onPremarket={() => void companion.premarket()}
          onPlaybook={() => setPlaybookOpen(true)}
          onQuestion={companion.question}
          onClose={() => setCompanionPanel((before) => ({ ...before, open: false }))}
        />
      )}
      {logsPanel.open && (
        <LogsPanel
          entries={logEntries}
          width={logsPanel.width}
          level={logsPanel.level}
          wrap={logsPanel.wrap}
          onLevel={(level) => setLogsPanel((before) => ({ ...before, level }))}
          onWrap={(wrap) => setLogsPanel((before) => ({ ...before, wrap }))}
          onWidth={(width) => setLogsPanel((before) => ({ ...before, width }))}
          onClear={() => {
            setLogEntries([])
            void clearLogs().catch(() => {})
          }}
          onClose={() => setLogsPanel((before) => ({ ...before, open: false }))}
        />
      )}
      </div>
    </div>
  )
}

export default App
