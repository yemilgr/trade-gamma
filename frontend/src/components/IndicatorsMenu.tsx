import type { IndicatorLayers } from '../indicatorLayers.ts'
import { RVOL_MODES, type RvolMode } from '../rvolMode.ts'
import {
  ATR_PERCENTS,
  INDICATORS,
  INDICATOR_GROUPS,
  MA_IDS,
  MA_SOURCES,
  OR_MINUTES,
  indicatorSummary,
  type AtrPercent,
  type IndicatorStatuses,
  type MaId,
  type MaSource,
  type MaSources,
  type OrMinutes,
} from '../indicators.ts'
import {
  INTERNAL_STYLES,
  internalNotice,
  summaryWithInternals,
  type InternalId,
  type InternalStyle,
  type InternalStyles,
} from '../internals.ts'
import type { Interval } from '../interval.ts'
import { IndicatorsGlyph, LANE_STYLE_GLYPHS, RVOL_MODE_GLYPHS } from './icons.tsx'
import { LineSample, Menu, MenuSwitch } from './Menu.tsx'

// The menu's sample of a fill mark: the purchase's triangle over the sale's
function FillMarkSample() {
  return (
    <svg width="18" height="14" viewBox="0 0 18 14" aria-hidden="true">
      <path d="M5 1 L1 6.5 H9 Z" fill="var(--positive)" />
      <path d="M13 13 L9 7.5 H17 Z" fill="var(--negative)" />
    </svg>
  )
}

// What each button says of its mode
const RVOL_MODE_LABELS: Record<RvolMode, string> = {
  volume: 'RVOL on the volume bars',
  candles: 'RVOL on the candles',
  histogram: 'RVOL as a histogram',
}

type Props = {
  // Which indicators are on
  layers: IndicatorLayers
  // Whether each draws a line over the candles on the chart, and if not, why
  statuses: IndicatorStatuses
  // The ticker of the chart shown, none for an option contract's: it has no internals
  internalsSymbol: string | null
  // The interval of the chart shown
  interval: Interval
  onLayers: (layers: IndicatorLayers) => void
  // How RVOL is shown
  rvolMode: RvolMode
  onRvolMode: (mode: RvolMode) => void
  // The minutes the opening range covers
  orMinutes: OrMinutes
  onOrMinutes: (minutes: OrMinutes) => void
  // The percents of the ATR the ATR levels draw
  atrPercents: readonly AtrPercent[]
  onAtrPercents: (percents: readonly AtrPercent[]) => void
  // What the moving averages are worked out from
  maSources: MaSources
  onMaSource: (id: MaId, source: MaSource) => void
  // Whether the fill marks (spec 33) are drawn
  fillMarks: boolean
  onFillMarks: (on: boolean) => void
  // Whether the chart's header lists the internals on (spec 43)
  internalsSummary: boolean
  onInternalsSummary: (on: boolean) => void
  // How each internal's lane is drawn (spec 46)
  internalStyles: InternalStyles
  onInternalStyle: (id: InternalId, style: InternalStyle) => void
}

/** The indicators over the candles: a switch for each, with its line's sample and why it isn't drawn. */
export function IndicatorsMenu({
  layers,
  statuses,
  internalsSymbol,
  interval,
  onLayers,
  rvolMode,
  onRvolMode,
  orMinutes,
  onOrMinutes,
  atrPercents,
  onAtrPercents,
  maSources,
  onMaSource,
  fillMarks,
  onFillMarks,
  internalsSummary,
  onInternalsSummary,
  internalStyles,
  onInternalStyle,
}: Props) {
  return (
    <Menu
      id="indicators"
      label="indicators"
      icon={<IndicatorsGlyph />}
      title="Indicators"
      summary={summaryWithInternals(
        indicatorSummary(layers, statuses, { orMinutes, atrPercents, maSources }),
        internalsSummary && internalsSymbol !== null,
      )}
    >
      {INDICATOR_GROUPS.filter(({ title }) => title !== 'Internals' || internalsSymbol !== null).map(({ title, ids }) => (
        <fieldset key={title} className="menu-group">
          <legend>{title}</legend>
          {ids.map((groupId) => INDICATORS.find(({ id }) => id === groupId)!).map(({ id, name, color, dash, internal, tooltip }) => {
          // The internals are the NYSE's, offered on any ticker's chart but a contract's
          const notice = internal ? internalNotice(internalsSymbol, interval) ?? statuses[id].notice : statuses[id].notice
          const row = (
            <MenuSwitch
              key={id}
              checked={layers[id]}
              disabled={notice?.disables}
              onChange={(on) => onLayers({ ...layers, [id]: on })}
              sample={
                <LineSample color={color} style={id === 'emaCloud' || id === 'rvol' ? 'band' : dash ? 'dashed' : 'solid'} />
              }
            >
              <span
                className="menu-switch-text"
                title={tooltip ?? (id === 'cvd' ? 'Cumulative volume delta, a rough estimate from the candles: a reference only, it differs from tick-based CVDs such as TradingView\'s' : undefined)}
              >
                {name}
                {notice && <span className="menu-note">{notice.text}</span>}
                {id === 'cvd' && !notice && <span className="menu-note">approximate</span>}
              </span>
            </MenuSwitch>
          )
          if ((MA_IDS as readonly string[]).includes(id)) {
            // What it is worked out from, as toggle buttons on its own line
            const maId = id as MaId
            const off = !layers[id] || notice?.disables
            return (
              <div key={id} className="menu-switch-pair">
                {row}
                <div className="menu-segmented menu-segmented-source" role="group" aria-label={`${name} calculated on`}>
                  {MA_SOURCES.map((source) => (
                    <button
                      type="button"
                      key={source}
                      title={source === 'current' ? 'Current timeframe' : 'Daily candles'}
                      aria-label={source === 'current' ? 'Current timeframe' : 'Daily candles'}
                      aria-pressed={source === maSources[maId]}
                      disabled={off}
                      onClick={() => onMaSource(maId, source)}
                    >
                      {source === 'current' ? 'C' : 'D'}
                    </button>
                  ))}
                </div>
              </div>
            )
          }
          if (internal) {
            // Whether its lane is a line or candles, as toggle buttons on its own line
            const off = !layers[id] || notice?.disables
            return (
              <div key={id} className="menu-switch-pair">
                {row}
                <div className="menu-segmented menu-segmented-icons" role="group" aria-label={`${name} lane drawn as`}>
                  {INTERNAL_STYLES.map((style) => {
                    const Glyph = LANE_STYLE_GLYPHS[style]
                    const label = style === 'line' ? 'Line of the closes' : 'Candles'
                    return (
                      <button
                        type="button"
                        key={style}
                        title={label}
                        aria-label={label}
                        aria-pressed={style === internalStyles[internal]}
                        disabled={off}
                        onClick={() => onInternalStyle(internal, style)}
                      >
                        <Glyph />
                      </button>
                    )
                  })}
                </div>
              </div>
            )
          }
          if (id === 'rvol') {
            // How it is shown, as toggle buttons on its own line
            const off = !layers.rvol || notice?.disables
            return (
              <div key={id} className="menu-switch-pair">
                {row}
                <div className="menu-segmented menu-segmented-icons" role="group" aria-label="RVOL shown as">
                  {(Object.keys(RVOL_MODES) as RvolMode[]).map((mode) => {
                    const Glyph = RVOL_MODE_GLYPHS[mode]
                    const label = RVOL_MODE_LABELS[mode]
                    return (
                      <button
                        type="button"
                        key={mode}
                        title={label}
                        aria-label={label}
                        aria-pressed={mode === rvolMode}
                        disabled={off}
                        onClick={() => onRvolMode(mode)}
                      >
                        <Glyph />
                      </button>
                    )
                  })}
                </div>
              </div>
            )
          }
          if (id === 'openingRange') {
            // The minutes it covers, as toggle buttons on its own line
            const off = !layers.openingRange || notice?.disables
            return (
              <div key={id} className="menu-switch-pair">
                {row}
                <div className="menu-segmented menu-segmented-compact" role="group" aria-label="Opening range minutes">
                  {OR_MINUTES.map((minutes) => (
                    <button
                      type="button"
                      key={minutes}
                      title={`First ${minutes} minutes`}
                      aria-label={`First ${minutes} minutes`}
                      aria-pressed={minutes === orMinutes}
                      disabled={off}
                      onClick={() => onOrMinutes(minutes)}
                    >
                      {minutes}
                    </button>
                  ))}
                </div>
              </div>
            )
          }
          if (id === 'atr') {
            // The percents it draws, each on or off, as toggle buttons on its own line
            const off = !layers.atr || notice?.disables
            return (
              <div key={id} className="menu-switch-pair">
                {row}
                <div className="menu-segmented menu-segmented-compact" role="group" aria-label="ATR percents">
                  {ATR_PERCENTS.map((percent) => (
                    <button
                      type="button"
                      key={percent}
                      title={`${percent}% of the ATR`}
                      aria-label={`${percent}% of the ATR`}
                      aria-pressed={atrPercents.includes(percent)}
                      disabled={off}
                      onClick={() =>
                        onAtrPercents(
                          atrPercents.includes(percent)
                            ? atrPercents.filter((p) => p !== percent)
                            : ATR_PERCENTS.filter((p) => p === percent || atrPercents.includes(p)),
                        )
                      }
                    >
                      {percent}
                    </button>
                  ))}
                </div>
              </div>
            )
          }
          if (id !== 'vwap') return row
          // The first standard deviation's band, on the VWAP's own line
          return (
            <div key={id} className="menu-switch-pair">
              {row}
              <MenuSwitch
                checked={layers.vwapBand}
                disabled={!layers.vwap || statuses.vwapBand.notice?.disables}
                onChange={(on) => onLayers({ ...layers, vwapBand: on })}
                sample={<LineSample color="--indicator-vwap" style="band" />}
              >
                ±1σ
              </MenuSwitch>
            </div>
          )
          })}
          {title === 'Internals' && (
            <MenuSwitch
              checked={internalsSummary}
              sample={null}
              onChange={onInternalsSummary}
            >
              <span
                className="menu-switch-text"
                title="The current value of each internal that is on, in the chart's header"
              >
                Internals summary
                <span className="menu-note">in the header</span>
              </span>
            </MenuSwitch>
          )}
        </fieldset>
      ))}
      <fieldset className="menu-group">
        <legend>Trades</legend>
        <MenuSwitch checked={fillMarks} onChange={onFillMarks} sample={<FillMarkSample />}>
          <span className="menu-switch-text">
            Trades
            <span className="menu-note">your buys and sells</span>
          </span>
        </MenuSwitch>
      </fieldset>
    </Menu>
  )
}
