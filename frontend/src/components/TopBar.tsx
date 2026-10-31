import type { GexLayers } from '../gexLayers.ts'
import type { IndicatorLayers } from '../indicatorLayers.ts'
import type { IndicatorStatuses } from '../indicators.ts'
import type { Layers } from '../layers.ts'
import { LAUNCHER } from '../shortcut.ts'
import type { Interval } from '../interval.ts'
import type { Metric } from '../types.ts'
import type { ConnectionStatus } from '../ws.ts'
import { GexMenu } from './GexMenu.tsx'
import { SearchGlyph } from './icons.tsx'
import { IndicatorsMenu } from './IndicatorsMenu.tsx'
import { IntervalMenu } from './IntervalMenu.tsx'
import { LiquidityMenu } from './LiquidityMenu.tsx'
import { ProfileTime } from './ProfileTime.tsx'
import { SessionPicker } from './SessionPicker.tsx'
import { StatusBadge } from './StatusBadge.tsx'

type Props = {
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
  indicatorStatuses: IndicatorStatuses
  error: string | null
  // What's being loaded while it is, else what to know about the profile shown
  notice: string | null
  // When the profile shown was taken (ISO-8601), live or not; null with none
  profileTs: string | null
  status: ConnectionStatus
  // Opens the ticker launcher
  onLauncher: () => void
  onSession: (session: string) => void
  onProfile: (label: string) => void
  onInterval: (interval: Interval) => void
  onMetric: (metric: Metric) => void
  onGexLayers: (layers: GexLayers) => void
  onLayers: (layers: Layers) => void
  onIndicatorLayers: (layers: IndicatorLayers) => void
}

export function TopBar({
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
  indicatorStatuses,
  error,
  notice,
  profileTs,
  status,
  onLauncher,
  onSession,
  onProfile,
  onInterval,
  onMetric,
  onGexLayers,
  onLayers,
  onIndicatorLayers,
}: Props) {
  return (
    <header className="top-bar">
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
      <LiquidityMenu layers={layers} onLayers={onLayers} />
      <IndicatorsMenu
        layers={indicatorLayers}
        statuses={indicatorStatuses}
        onLayers={onIndicatorLayers}
      />
      {error ? (
        <span className="top-bar-error" role="alert" title={error}>
          {error}
        </span>
      ) : (
        notice && <span className="top-bar-notice">{notice}</span>
      )}
      <div className="top-bar-end">
        <ProfileTime ts={profileTs} />
        <StatusBadge status={status} />
      </div>
    </header>
  )
}
