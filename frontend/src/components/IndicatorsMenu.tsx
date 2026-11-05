import type { IndicatorLayers } from '../indicatorLayers.ts'
import { INDICATORS, indicatorSummary, type IndicatorStatuses } from '../indicators.ts'
import { IndicatorsGlyph } from './icons.tsx'
import { LineSample, Menu, MenuSwitch } from './Menu.tsx'

type Props = {
  // Which indicators are on
  layers: IndicatorLayers
  // Whether each draws a line over the candles on the chart, and if not, why
  statuses: IndicatorStatuses
  onLayers: (layers: IndicatorLayers) => void
}

/** The indicators over the candles: a switch for each, with its line's sample and why it isn't drawn. */
export function IndicatorsMenu({ layers, statuses, onLayers }: Props) {
  return (
    <Menu
      id="indicators"
      label="indicators"
      icon={<IndicatorsGlyph />}
      title="Indicators"
      summary={indicatorSummary(layers, statuses)}
    >
      <fieldset className="menu-group">
        <legend>show</legend>
        {INDICATORS.filter(({ id }) => id !== 'vwapBand').map(({ id, name, color, dash }) => {
          const { notice } = statuses[id]
          const row = (
            <MenuSwitch
              key={id}
              checked={layers[id]}
              disabled={notice?.disables}
              onChange={(on) => onLayers({ ...layers, [id]: on })}
              sample={
                <LineSample color={color} style={id === 'emaCloud' ? 'band' : dash ? 'dashed' : 'solid'} />
              }
            >
              {name}
              {notice && <span className="menu-note">{notice.text}</span>}
            </MenuSwitch>
          )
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
    </Menu>
  )
}
