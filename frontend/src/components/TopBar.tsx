import type { GexLayers } from '../gexLayers.ts'
import type { Layers } from '../layers.ts'
import { LAUNCHER } from '../shortcut.ts'
import type { Interval, Metric } from '../types.ts'
import type { ConnectionStatus } from '../ws.ts'
import { GexMenu } from './GexMenu.tsx'
import { LiquidityMenu } from './LiquidityMenu.tsx'
import { ProfileTime } from './ProfileTime.tsx'
import { SessionPicker } from './SessionPicker.tsx'
import { StatusBadge } from './StatusBadge.tsx'

const INTERVALS: Interval[] = ['1m', '5m', '15m']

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
  // The profile shown: a quarter hour, or '' for "último"
  profileLabel: string
  interval: Interval
  metric: Metric
  // What the GEX draws, each on or off
  gexLayers: GexLayers
  // The DTE of each expiration of the profile shown; none without one
  dtes: number[]
  // The liquidity layers and how they're drawn
  layers: Layers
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
}: Props) {
  return (
    <header className="top-bar">
      <div className="field">
        <label htmlFor="ticker">ticker</label>
        <button
          type="button"
          id="ticker"
          className="ticker-button"
          aria-haspopup="dialog"
          aria-keyshortcuts={LAUNCHER.keys}
          title={`Cambiar de ticker (${LAUNCHER.hint})`}
          onClick={onLauncher}
        >
          {symbol}
          <kbd>{LAUNCHER.hint}</kbd>
        </button>
      </div>
      <SessionPicker
        latest={latestSession}
        session={session}
        recorded={recordedSessions}
        onSession={onSession}
      />
      <div className="field">
        <label htmlFor="interval">velas</label>
        <select
          id="interval"
          value={interval}
          onChange={(event) => onInterval(event.target.value as Interval)}
        >
          {INTERVALS.map((option) => (
            <option key={option}>{option}</option>
          ))}
        </select>
      </div>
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
