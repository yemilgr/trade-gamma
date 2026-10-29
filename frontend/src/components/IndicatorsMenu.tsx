import type { IndicatorLayers } from '../indicatorLayers.ts'
import { INDICATORS, indicatorSummary, type IndicatorStatuses } from '../indicators.ts'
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
    <Menu id="indicators" label="indicadores" summary={indicatorSummary(layers, statuses)}>
      <fieldset className="menu-group">
        <legend>mostrar</legend>
        {INDICATORS.map(({ id, name, color }) => {
          const { notice } = statuses[id]
          return (
            <MenuSwitch
              key={id}
              checked={layers[id]}
              disabled={notice?.disables}
              onChange={(on) => onLayers({ ...layers, [id]: on })}
              sample={<LineSample color={color} style="solid" />}
            >
              {name}
              {notice && <span className="menu-note">{notice.text}</span>}
            </MenuSwitch>
          )
        })}
      </fieldset>
    </Menu>
  )
}
