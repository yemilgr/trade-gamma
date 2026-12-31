import type { AlertPrefs } from '../alerts.ts'
import type { GexLayers, MetricChoice } from '../gexLayers.ts'
import type { IndicatorLayers } from '../indicatorLayers.ts'
import type { AtrPercent, MaId, MaSource, MaSources, OrMinutes } from '../indicators.ts'
import type { RvolMode } from '../rvolMode.ts'
import type { IndicatorStatuses } from '../indicators.ts'
import type { Layers } from '../layers.ts'
import { JOURNAL, LAUNCHER, REPLAY_TOGGLE, SETTINGS, WATCHLIST } from '../shortcut.ts'
import { formatAvgPrice } from '../account.ts'
import type { OpenKind } from '../openOrder.ts'
import type { ThemeId, ThemeSide } from '../theme.ts'
import type { Interval } from '../interval.ts'
import type { LayoutKind, Sync, SyncGroup } from '../layout.ts'
import type { Session } from '../marketStatus.ts'
import type { Metric } from '../types.ts'
import type { ConnectionStatus } from '../ws.ts'
import { AlertsMenu } from './AlertsMenu.tsx'
import { GexMenu } from './GexMenu.tsx'
import { CompanionGlyph, JournalGlyph, ReplayGlyph, MoonGlyph, SearchGlyph, SettingsGlyph, SunGlyph, WatchlistGlyph } from './icons.tsx'
import { IndicatorsMenu } from './IndicatorsMenu.tsx'
import { IntervalMenu } from './IntervalMenu.tsx'
import { LayoutMenu } from './LayoutMenu.tsx'
import { LiquidityMenu } from './LiquidityMenu.tsx'
import { MarketStatus } from './MarketStatus.tsx'
import { SessionPicker } from './SessionPicker.tsx'
import { StatusBadge, type ReconnectState } from './StatusBadge.tsx'
import { TradeMenu } from './TradeMenu.tsx'

// Of the active chart, but for the layout, the page's, and the status and
// the drawings not saved, which are the backend's
type Props = {
  // The layout the page is split in, and choosing another
  layoutKind: LayoutKind
  onLayoutKind: (kind: LayoutKind) => void
  // Told the market's session, which the top bar keeps
  onMarketSession: (session: Session) => void
  // Which settings the charts share, and turning one on or off
  sync: Sync
  onSync: (group: SyncGroup, on: boolean) => void
  // The ticker asked for: the one shown, or the one loading
  symbol: string
  // The latest session to have opened, the live view's
  latestSession: string
  // The session shown
  session: string
  // The sessions with recordings
  recordedSessions: string[]
  // The quarter hours to choose from besides "último"
  profileLabels: string[]
  // The profile shown: a quarter hour, or '' for "latest"
  profileLabel: string
  interval: Interval
  metric: Metric
  // What the GEX draws, each on or off
  gexLayers: GexLayers
  // The DTE of each expiration of the profile shown; none without one
  dtes: number[]
  // The liquidity layers and how they're drawn
  layers: Layers
  // Which indicators are on, and whether each draws a line over the candles
  // on the chart, and if not, why
  indicatorLayers: IndicatorLayers
  rvolMode: RvolMode
  orMinutes: OrMinutes
  atrPercents: readonly AtrPercent[]
  maSources: MaSources
  // Whether the market panel, with the Market Internals Score, is on the page
  marketOpen: boolean
  // Whether the fill marks are drawn
  fillMarks: boolean
  indicatorStatuses: IndicatorStatuses
  // What pops up an alert, one for the whole app
  alertPrefs: AlertPrefs
  // What the ticker shown has loaded, which some alerts need
  alertNeeds: { gex: boolean; liquidity: boolean }
  // The page's theme
  theme: ThemeId
  // The last price of the ticker shown; null when unknown
  price: number | null
  // The sidebar and the journal, each shown or hidden by its button
  watchlistOpen: boolean
  onWatchlist: () => void
  onJournal: () => void
  onSettings: () => void
  // Which of the pair's themes is shown, and the switch to the other
  themeSide: ThemeSide
  onToggleTheme: () => void
  // An Open asked from the Trade button, as its shortcut asks it
  onTrade: (kind: OpenKind) => void
  // Whether a change to the drawings waits to be saved, the backend down or failing
  drawingsUnsaved: boolean
  // Whether a change to the watchlist waits to be saved
  watchlistUnsaved: boolean
  // The settings the backend hasn't been sent
  settingsUnsaved: boolean
  // Whether a change to the kept state (theme, layout…) waits to be saved
  prefsUnsaved: boolean
  status: ConnectionStatus
  reconnecting: ReconnectState
  onReconnect: () => void
  // Opens the ticker launcher
  onLauncher: () => void
  onSession: (session: string) => void
  // Whether the charts replay a session (spec 64), and entering or leaving it
  replaying: boolean
  onReplay: () => void
  onProfile: (label: string) => void
  onInterval: (interval: Interval) => void
  onMetric: (choice: MetricChoice) => void
  onGexLayers: (layers: GexLayers) => void
  onLayers: (layers: Layers) => void
  onIndicatorLayers: (layers: IndicatorLayers) => void
  onRvolMode: (mode: RvolMode) => void
  onMarket: () => void
  onOrMinutes: (minutes: OrMinutes) => void
  onAtrPercents: (percents: readonly AtrPercent[]) => void
  onMaSource: (id: MaId, source: MaSource) => void
  onFillMarks: (on: boolean) => void
  onAlertPrefs: (prefs: AlertPrefs) => void
  // The companion's panel (spec 57), open or closed
  companionOpen: boolean
  onCompanion: () => void
  // The ticker is a continuous future (spec 71): charted only, so no replay, GEX, liquidity or companion
  future: boolean
}

export function TopBar({
  sync,
  onSync,
  layoutKind,
  onLayoutKind,
  onMarketSession,
  symbol,
  latestSession,
  session,
  recordedSessions,
  profileLabels,
  profileLabel,
  interval,
  metric,
  gexLayers,
  dtes,
  layers,
  indicatorLayers,
  rvolMode,
  orMinutes,
  atrPercents,
  maSources,
  marketOpen,
  fillMarks,
  indicatorStatuses,
  alertPrefs,
  alertNeeds,
  theme,
  price,
  watchlistOpen,
  onWatchlist,
  onJournal,
  onSettings,
  themeSide,
  onToggleTheme,
  onTrade,
  drawingsUnsaved,
  watchlistUnsaved,
  settingsUnsaved,
  prefsUnsaved,
  status,
  reconnecting,
  onReconnect,
  onLauncher,
  onSession,
  replaying,
  onReplay,
  onProfile,
  onInterval,
  onMetric,
  onGexLayers,
  onLayers,
  onIndicatorLayers,
  onRvolMode,
  onMarket,
  onOrMinutes,
  onAtrPercents,
  onMaSource,
  onFillMarks,
  onAlertPrefs,
  companionOpen,
  onCompanion,
  future,
}: Props) {
  return (
    <header className="top-bar">
      <LayoutMenu kind={layoutKind} onKind={onLayoutKind} sync={sync} onSync={onSync} />
      <div className="field">
        <button
          type="button"
          id="ticker"
          className="ticker-button"
          aria-haspopup="dialog"
          aria-keyshortcuts={LAUNCHER.keys}
          title={`Change ticker (${LAUNCHER.hint})`}
          onClick={onLauncher}
        >
          <span className="field-icon">
            <SearchGlyph />
          </span>
          <span className="visually-hidden">ticker </span>
          {symbol}
          {price !== null && <span className="ticker-price">{formatAvgPrice(price)}</span>}
        </button>
      </div>
      <SessionPicker
        latest={latestSession}
        session={session}
        recorded={recordedSessions}
        onSession={onSession}
      />
      {!future && (
        <button
          type="button"
          className="menu-button replay-button"
          aria-label="Replay"
          aria-keyshortcuts={REPLAY_TOGGLE.keys}
          title={`${replaying ? 'Back to live' : 'Replay this session'} (${REPLAY_TOGGLE.hint})`}
          aria-pressed={replaying}
          onClick={onReplay}
        >
          <ReplayGlyph />
        </button>
      )}
      <IntervalMenu interval={interval} onInterval={onInterval} />
      <span className="top-bar-sep" aria-hidden="true" />
      {!future && (
        <GexMenu
          profileLabels={profileLabels}
          profileLabel={profileLabel}
          metric={metric}
          layers={gexLayers}
          dtes={dtes}
          replaying={replaying}
          onProfile={onProfile}
          onMetric={onMetric}
          onLayers={onGexLayers}
        />
      )}
      {!future && <LiquidityMenu layers={layers} theme={theme} onLayers={onLayers} />}
      <IndicatorsMenu
        layers={indicatorLayers}
        statuses={indicatorStatuses}
        onLayers={onIndicatorLayers}
        rvolMode={rvolMode}
        onRvolMode={onRvolMode}
        orMinutes={orMinutes}
        onOrMinutes={onOrMinutes}
        atrPercents={atrPercents}
        onAtrPercents={onAtrPercents}
        marketOpen={marketOpen}
        onMarket={onMarket}
        maSources={maSources}
        onMaSource={onMaSource}
        fillMarks={fillMarks}
        onFillMarks={onFillMarks}
      />
      {drawingsUnsaved && <span className="top-bar-notice">drawings not saved</span>}
      {watchlistUnsaved && <span className="top-bar-notice">watchlist not saved</span>}
      {settingsUnsaved && <span className="top-bar-notice">settings not applied</span>}
      {prefsUnsaved && <span className="top-bar-notice">preferences not saved</span>}
      <div className="top-bar-end">
        <TradeMenu symbol={symbol} future={future} onTrade={onTrade} />
        <button
          type="button"
          className="menu-button menu-button-icon"
          aria-label="Watchlist"
          title={`Watchlist · ${WATCHLIST.hint}`}
          aria-keyshortcuts={WATCHLIST.keys}
          aria-pressed={watchlistOpen}
          onClick={onWatchlist}
        >
          <WatchlistGlyph />
        </button>
        <button
          type="button"
          className="menu-button menu-button-icon"
          aria-label="Trading journal"
          title={`Trading journal · ${JOURNAL.hint}`}
          aria-keyshortcuts={JOURNAL.keys}
          onClick={onJournal}
        >
          <JournalGlyph />
        </button>
        <AlertsMenu prefs={alertPrefs} onPrefs={onAlertPrefs} loaded={alertNeeds} />
        {!future && (
          <button
            type="button"
            className="menu-button menu-button-icon"
            aria-label="Companion"
            title="Companion"
            aria-pressed={companionOpen}
            onClick={onCompanion}
          >
            <CompanionGlyph />
          </button>
        )}
        <button
          type="button"
          className="menu-button menu-button-icon"
          aria-label={themeSide === 'dark' ? 'Switch to the light theme' : 'Switch to the dark theme'}
          title={themeSide === 'dark' ? 'Light theme' : 'Dark theme'}
          onClick={onToggleTheme}
        >
          {themeSide === 'dark' ? <SunGlyph /> : <MoonGlyph />}
        </button>
        <button
          type="button"
          className="menu-button menu-button-icon"
          aria-label="Settings"
          title={`Settings · ${SETTINGS.hint}`}
          aria-keyshortcuts={SETTINGS.keys}
          onClick={onSettings}
        >
          <SettingsGlyph />
        </button>
        <span className="top-bar-sep" aria-hidden="true" />
        <div className="top-bar-status">
          <StatusBadge status={status} reconnecting={reconnecting} onReconnect={onReconnect} />
          <MarketStatus connected={status === 'active'} onSession={onMarketSession} />
        </div>
      </div>
    </header>
  )
}
