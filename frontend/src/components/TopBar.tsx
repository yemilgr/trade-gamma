import type { GexLayers } from '../gexLayers.ts'
import type { IndicatorLayers } from '../indicatorLayers.ts'
import type { AtrPercent, MaId, MaSource, MaSources, OrMinutes } from '../indicators.ts'
import type { RvolMode } from '../rvolMode.ts'
import type { IndicatorStatuses } from '../indicators.ts'
import type { Layers } from '../layers.ts'
import { LAUNCHER, SETTINGS, WATCHLIST } from '../shortcut.ts'
import type { ThemeId } from '../theme.ts'
import type { Interval } from '../interval.ts'
import type { LayoutKind, Sync, SyncGroup } from '../layout.ts'
import type { Metric } from '../types.ts'
import type { ConnectionStatus } from '../ws.ts'
import { GexMenu } from './GexMenu.tsx'
import { SearchGlyph, SettingsGlyph, WatchlistGlyph } from './icons.tsx'
import { IndicatorsMenu } from './IndicatorsMenu.tsx'
import { IntervalMenu } from './IntervalMenu.tsx'
import { LayoutMenu } from './LayoutMenu.tsx'
import { LiquidityMenu } from './LiquidityMenu.tsx'
import { SessionPicker } from './SessionPicker.tsx'
import { StatusBadge, type ReconnectState } from './StatusBadge.tsx'
import { ThemeMenu } from './ThemeMenu.tsx'

// Of the active chart, but for the layout, the page's, and the status and
// the drawings not saved, which are the backend's
type Props = {
  // The layout the page is split in, and choosing another
  layoutKind: LayoutKind
  onLayoutKind: (kind: LayoutKind) => void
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
  // Whether the fill marks are drawn
  fillMarks: boolean
  indicatorStatuses: IndicatorStatuses
  // The page's theme
  theme: ThemeId
  // Whether a change to the drawings waits to be saved, the backend down or failing
  drawingsUnsaved: boolean
  // Whether the watchlist sidebar is open, toggling it, and whether a change to it waits to be saved
  watchlistOpen: boolean
  onWatchlist: () => void
  watchlistUnsaved: boolean
  // The settings the backend hasn't been sent
  settingsUnsaved: boolean
  // Whether a change to the kept state (theme, layout…) waits to be saved
  prefsUnsaved: boolean
  // Opens the settings dialog
  onSettings: () => void
  status: ConnectionStatus
  reconnecting: ReconnectState
  onReconnect: () => void
  // Opens the ticker launcher
  onLauncher: () => void
  onSession: (session: string) => void
  onProfile: (label: string) => void
  onInterval: (interval: Interval) => void
  onMetric: (metric: Metric) => void
  onGexLayers: (layers: GexLayers) => void
  onLayers: (layers: Layers) => void
  onIndicatorLayers: (layers: IndicatorLayers) => void
  onRvolMode: (mode: RvolMode) => void
  onOrMinutes: (minutes: OrMinutes) => void
  onAtrPercents: (percents: readonly AtrPercent[]) => void
  onMaSource: (id: MaId, source: MaSource) => void
  onFillMarks: (on: boolean) => void
  onTheme: (theme: ThemeId) => void
}

export function TopBar({
  sync,
  onSync,
  layoutKind,
  onLayoutKind,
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
  fillMarks,
  indicatorStatuses,
  theme,
  drawingsUnsaved,
  watchlistOpen,
  onWatchlist,
  watchlistUnsaved,
  settingsUnsaved,
  prefsUnsaved,
  onSettings,
  status,
  reconnecting,
  onReconnect,
  onLauncher,
  onSession,
  onProfile,
  onInterval,
  onMetric,
  onGexLayers,
  onLayers,
  onIndicatorLayers,
  onRvolMode,
  onOrMinutes,
  onAtrPercents,
  onMaSource,
  onFillMarks,
  onTheme,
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
        </button>
      </div>
      <SessionPicker
        latest={latestSession}
        session={session}
        recorded={recordedSessions}
        onSession={onSession}
      />
      <IntervalMenu interval={interval} onInterval={onInterval} />
      <GexMenu
        profileLabels={profileLabels}
        profileLabel={profileLabel}
        metric={metric}
        layers={gexLayers}
        dtes={dtes}
        onProfile={onProfile}
        onMetric={onMetric}
        onLayers={onGexLayers}
      />
      <LiquidityMenu layers={layers} theme={theme} onLayers={onLayers} />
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
        maSources={maSources}
        onMaSource={onMaSource}
        fillMarks={fillMarks}
        onFillMarks={onFillMarks}
      />
      <ThemeMenu theme={theme} onTheme={onTheme} />
      {drawingsUnsaved && <span className="top-bar-notice">drawings not saved</span>}
      {watchlistUnsaved && <span className="top-bar-notice">watchlist not saved</span>}
      {settingsUnsaved && <span className="top-bar-notice">settings not applied</span>}
      {prefsUnsaved && <span className="top-bar-notice">preferences not saved</span>}
      <div className="top-bar-end">
        <button
          type="button"
          className="ticker-button"
          aria-pressed={watchlistOpen}
          aria-keyshortcuts={WATCHLIST.keys}
          title={`Watchlist · ${WATCHLIST.hint}`}
          onClick={onWatchlist}
        >
          <span className="field-icon">
            <WatchlistGlyph />
          </span>
          <span className="visually-hidden">watchlist</span>
        </button>
        <button
          type="button"
          className="ticker-button"
          aria-haspopup="dialog"
          aria-keyshortcuts={SETTINGS.keys}
          title={`Settings · ${SETTINGS.hint}`}
          onClick={onSettings}
        >
          <span className="field-icon">
            <SettingsGlyph />
          </span>
          <span className="visually-hidden">settings</span>
        </button>
        <StatusBadge status={status} reconnecting={reconnecting} onReconnect={onReconnect} />
      </div>
    </header>
  )
}
