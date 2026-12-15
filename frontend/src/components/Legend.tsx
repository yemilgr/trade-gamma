import type { Level } from '../chart/levels.ts'
import { MAXIMIZE_CHART } from '../shortcut.ts'
import { MaximizeGlyph, RestoreGlyph } from './icons.tsx'
import { typedTicker } from '../launcher.ts'
import { TickerIcon } from './TickerIcon.tsx'
import { dayTimeET } from '../time.ts'
import type { LoadButton } from '../loaded.ts'
import { REGIME_TITLES, netGexRows } from '../netGex.ts'
import type { ContractGreeks, Metric, NetGex } from '../types.ts'
import { GreeksPanel } from './GreeksPanel.tsx'
import { MisReadout } from './MisReadout.tsx'
import type { InternalsSource } from '../internalsFeed.ts'
import type { MisNotice } from '../mis.ts'

// Whether a chart takes the whole layout, and what maximizes or restores it
export type Maximize = { maximized: boolean; onToggle: () => void }

type Props = {
  // The chart's ticker and interval: SPY · 5m
  symbol: string
  interval: string
  // When the profile shown was taken (ISO-8601), live or not; null with none
  profileTs: string | null
  // Why the chart or its profile failed to load, over its notices
  error: string | null
  // What's being loaded while it is, else what to know about what's shown
  notices: string[]
  // The cycle that just calculated the GEX, for a moment; null otherwise
  calculated: number | null
  // The buttons that load the ticker's GEX and liquidity, and what a press does
  loadButtons: LoadButton[]
  onLoadButton: (button: LoadButton) => void
  // The ATR against the expected move, while the ATR levels are on; none otherwise
  atrChip: string | null
  // The shown profile's net GEX in the chart's metric; none without one or with the GEX hidden
  netGex: NetGex | null
  // With composite bars, whose metric the net GEX is, to say it; else null
  netGexMetric: Metric | null
  // Where the Market Internals Score is read from (spec 65), null with it off, whether its components have lines,
  // and who is told what its panel is to say (MisReadout)
  mis: InternalsSource | null
  misComponents: boolean
  onMisNotice: (notice: MisNotice | null) => void
  // The major levels on the chart
  levels: Level[]
  // Whether the chart takes the whole layout, and what maximizes or
  // restores it; none with one chart
  maximize: Maximize | null
  // The Greeks panel of a contract chart: shown with a value (null while waiting for them); `undefined` on a ticker's chart
  greeks?: ContractGreeks | null
}

/**
 * The chart's legend, at its top left: its ticker and interval, when its
 * profile was taken, its error or notices, and a label for each major
 * level with a sample of its line.
 */
export function Legend({ symbol, interval, profileTs, error, notices, calculated, loadButtons, onLoadButton, atrChip, netGex, netGexMetric, mis, misComponents, onMisNotice, levels, maximize, greeks }: Props) {
  const toggleName = maximize?.maximized ? 'Restore layout' : 'Maximize chart'
  return (
    <div className="legend">
      <div className="legend-head">
        {symbol !== '' && <TickerIcon ticker={typedTicker(symbol)} size="small" />}
        <span className="legend-title">
          {symbol === '' ? 'No ticker' : `${symbol} · ${interval}`}
        </span>
        {maximize && (
          <button
            type="button"
            className="legend-maximize"
            title={`${toggleName} · ${MAXIMIZE_CHART.hint}`}
            aria-label={toggleName}
            aria-pressed={maximize.maximized}
            aria-keyshortcuts={MAXIMIZE_CHART.keys}
            onClick={maximize.onToggle}
          >
            {maximize.maximized ? <RestoreGlyph /> : <MaximizeGlyph />}
          </button>
        )}
        {loadButtons.map((button) => (
          <button
            key={button.kind}
            type="button"
            className={`legend-load${button.on ? ' legend-load-on' : ''}`}
            title={button.title}
            aria-pressed={button.on}
            disabled={button.locked}
            onClick={() => onLoadButton(button)}
          >
            {button.label}
          </button>
        ))}
        {profileTs && <span className="legend-time">GEX · {dayTimeET(profileTs)} ET</span>}
        {calculated !== null && (
          // Keyed by the cycle, so one right after another starts over
          <span key={calculated} className="legend-calculated" role="status">
            GEX calculated
          </span>
        )}
        {atrChip && <span className="legend-atr">{atrChip}</span>}
        {error ? (
          <span className="legend-error" role="alert" title={error}>
            {error}
          </span>
        ) : (
          notices.length > 0 && <span className="legend-notice">{notices.join(' · ')}</span>
        )}
      </div>
      {netGex && (
        <div className="legend-net-gex">
          {netGexRows(netGex, netGexMetric).map((row) => (
            <span
              key={row.label}
              className={`net-gex-${row.regime}`}
              title={REGIME_TITLES[row.regime]}
            >
              {row.label} {row.value}
            </span>
          ))}
        </div>
      )}
      {mis && <MisReadout source={mis} lines={misComponents} onNotice={onMisNotice} />}
      {greeks !== undefined && <GreeksPanel greeks={greeks} />}
      {levels.length > 0 && (
        <ul className="legend-levels">
          {levels.map((level) => (
            <li key={level.label} className="legend-item">
              <span
                className={`legend-line legend-line-${level.style}`}
                style={{ color: `var(${level.color})` }}
              />
              {level.label}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
