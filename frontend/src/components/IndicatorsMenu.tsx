import type { IndicatorLayers } from '../indicatorLayers.ts'
import { INDICATORS, indicatorSummary, type IndicatorId, type Notice } from '../indicators.ts'
import { LineSample, Menu, MenuSwitch } from './Menu.tsx'

type Props = {
  // Which indicators are on
  layers: IndicatorLayers
  // Why each isn't drawn over the candles on screen, if it isn't
  notices: Record<IndicatorId, Notice | null>
  onLayers: (layers: IndicatorLayers) => void
}

/** The indicators over the candles: a switch for each, with its line's sample and why it isn't drawn. */
export function IndicatorsMenu({ layers, notices, onLayers }: Props) {
  return (
    <Menu id="indicators" label="indicadores" summary={indicatorSummary(layers, notices)}>
      <fieldset className="menu-group">
        <legend>mostrar</legend>
        {INDICATORS.map(({ id, name, color }) => (
          <MenuSwitch
            key={id}
            checked={layers[id]}
            disabled={notices[id]?.disables}
            onChange={(on) => onLayers({ ...layers, [id]: on })}
            sample={<LineSample color={color} style="solid" />}
          >
            {name}
            {notices[id] && <span className="menu-note">{notices[id].text}</span>}
          </MenuSwitch>
        ))}
      </fieldset>
    </Menu>
  )
}
