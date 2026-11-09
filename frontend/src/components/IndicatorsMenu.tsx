import type { IndicatorLayers } from '../indicatorLayers.ts'
import { RVOL_MODES, type RvolMode } from '../rvolMode.ts'
import {
  ATR_PERCENTS,
  INDICATORS,
  INDICATOR_GROUPS,
  OR_MINUTES,
  indicatorSummary,
  type AtrPercent,
  type IndicatorStatuses,
  type OrMinutes,
} from '../indicators.ts'
import { IndicatorsGlyph, RVOL_MODE_GLYPHS } from './icons.tsx'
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
  // Whether the fill marks (spec 33) are drawn
  fillMarks: boolean
  onFillMarks: (on: boolean) => void
}

/** The indicators over the candles: a switch for each, with its line's sample and why it isn't drawn. */
export function IndicatorsMenu({
  layers,
  statuses,
  onLayers,
  rvolMode,
  onRvolMode,
  orMinutes,
  onOrMinutes,
  atrPercents,
  onAtrPercents,
  fillMarks,
  onFillMarks,
}: Props) {
  return (
    <Menu
      id="indicators"
      label="indicators"
      icon={<IndicatorsGlyph />}
      title="Indicators"
      summary={indicatorSummary(layers, statuses, { orMinutes, atrPercents })}
    >
      {INDICATOR_GROUPS.map(({ title, ids }) => (
        <fieldset key={title} className="menu-group">
          <legend>{title}</legend>
          {ids.map((groupId) => INDICATORS.find(({ id }) => id === groupId)!).map(({ id, name, color, dash }) => {
          const { notice } = statuses[id]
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
              {name}
              {notice && <span className="menu-note">{notice.text}</span>}
            </MenuSwitch>
          )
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
        </fieldset>
      ))}
      <fieldset className="menu-group">
        <legend>Trades</legend>
        <MenuSwitch checked={fillMarks} onChange={onFillMarks} sample={<FillMarkSample />}>
          Trades
          <span className="menu-note">your buys and sells</span>
        </MenuSwitch>
      </fieldset>
    </Menu>
  )
}
