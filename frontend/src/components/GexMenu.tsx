import type { GexLayers } from '../gexLayers.ts'
import type { Metric } from '../types.ts'
import { LineSample, Menu, MenuSwitch } from './Menu.tsx'

const METRICS: Metric[] = ['VOL', 'OI']

// The CSS variables with each metric's colors: its positive bars' and
// major levels', for the samples beside their switches
const SAMPLE_COLORS: Record<Metric, { bar: string; major: string }> = {
  VOL: { bar: '--bar-positive', major: '--positive' },
  OI: { bar: '--oi-bar-positive', major: '--oi-positive' },
}

// The 1st expiration's majors are dashed, the 2nd's dotted
const MAJOR_STYLES = ['dashed', 'dotted'] as const

// Where an expiration stands among the profile's, for when it has no DTE yet
const ORDINALS = ['1.ª', '2.ª']

type Props = {
  // The quarter hours to choose from besides "último"
  profileLabels: string[]
  // The profile shown: a quarter hour, or '' for "último"
  profileLabel: string
  metric: Metric
  // What the GEX draws, each on or off
  layers: GexLayers
  // The DTE of each expiration of the profile shown; none without one
  dtes: number[]
  onProfile: (label: string) => void
  onMetric: (metric: Metric) => void
  onLayers: (layers: GexLayers) => void
}

/** All about the GEX profile in one place: which one, its metric, and what of it is drawn. */
export function GexMenu({
  profileLabels,
  profileLabel,
  metric,
  layers,
  dtes,
  onProfile,
  onMetric,
  onLayers,
}: Props) {
  const colors = SAMPLE_COLORS[metric]

  return (
    <Menu id="gex" label="gex" summary={`${metric} · ${profileLabel || 'último'}`}>
      <div className="menu-row">
        <label htmlFor="profile">perfil</label>
        <select
          id="profile"
          value={profileLabel}
          onChange={(event) => onProfile(event.target.value)}
        >
          <option value="">último</option>
          {profileLabels.map((label) => (
            <option key={label}>{label}</option>
          ))}
        </select>
      </div>
      <div className="menu-row">
        <span id="gex-metric">métrica</span>
        <div className="menu-segmented" role="group" aria-labelledby="gex-metric">
          {METRICS.map((option) => (
            <button
              type="button"
              key={option}
              aria-pressed={option === metric}
              onClick={() => onMetric(option)}
            >
              {option}
            </button>
          ))}
        </div>
      </div>
      <fieldset className="menu-group">
        <legend>mostrar</legend>
        <MenuSwitch
          checked={layers.bars}
          onChange={(bars) => onLayers({ ...layers, bars })}
          sample={<span className="menu-bar" style={{ background: `var(${colors.bar})` }} />}
        >
          barras
        </MenuSwitch>
        {MAJOR_STYLES.map((style, index) => (
          <MenuSwitch
            key={style}
            checked={layers.majors[index]}
            onChange={(on) => {
              const majors: GexLayers['majors'] = [...layers.majors]
              majors[index] = on
              onLayers({ ...layers, majors })
            }}
            sample={<LineSample color={colors.major} style={style} />}
          >
            mayores{' '}
            {dtes[index] !== undefined ? `${dtes[index]}DTE` : `${ORDINALS[index]} exp.`}
          </MenuSwitch>
        ))}
        <MenuSwitch
          checked={layers.zeroGamma}
          onChange={(zeroGamma) => onLayers({ ...layers, zeroGamma })}
          sample={<LineSample color="--zero-gamma" style="dotted" />}
        >
          zero gamma y zonas
        </MenuSwitch>
        <MenuSwitch
          checked={layers.expectedMove}
          onChange={(expectedMove) => onLayers({ ...layers, expectedMove })}
          sample={<LineSample color="--expected-move" style="dotted" />}
        >
          movimiento esperado
        </MenuSwitch>
      </fieldset>
    </Menu>
  )
}
