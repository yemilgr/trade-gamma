import { pressMetric, type GexLayers, type MetricChoice } from '../gexLayers.ts'
import { METRICS, type Metric } from '../types.ts'
import { GexGlyph } from './icons.tsx'
import { LineSample, Menu, MenuSwitch } from './Menu.tsx'

// The CSS variables with each metric's colors: its positive bars' and
// major levels', for the samples beside their switches
const SAMPLE_COLORS: Record<Metric, { bar: string; major: string }> = {
  VOL: { bar: '--bar-positive', major: '--positive' },
  OI: { bar: '--oi-bar-positive', major: '--oi-positive' },
}

// The 1st expiration's majors are dashed, the 2nd's dotted
const MAJOR_STYLES = ['dashed', 'dotted'] as const

// Where an expiration stands among the profile's, for when it has no DTE yet
const ORDINALS = ['1st', '2nd']

type Props = {
  // The quarter hours to choose from besides "latest"
  profileLabels: string[]
  // The profile shown: a quarter hour, or '' for "latest"
  profileLabel: string
  metric: Metric
  // What the GEX draws, each on or off
  layers: GexLayers
  // The DTE of each expiration of the profile shown; none without one
  dtes: number[]
  // A replay (spec 64) chooses the profile by its clock
  replaying: boolean
  onProfile: (label: string) => void
  // The metrics on, as a press of their buttons leaves them
  onMetric: (choice: MetricChoice) => void
  onLayers: (layers: GexLayers) => void
}

/** All about the GEX profile in one place: which one, its metric, and what of it is drawn. */
export function GexMenu({
  profileLabels,
  profileLabel,
  metric,
  layers,
  dtes,
  replaying,
  onProfile,
  onMetric,
  onLayers,
}: Props) {
  const colors = SAMPLE_COLORS[metric]

  return (
    <Menu
      id="gex"
      label="GEX"
      icon={<GexGlyph />}
      title={`GEX · ${layers.metricOff ? 'off' : layers.composite ? METRICS.join('+') : metric} · ${replaying ? 'replay' : profileLabel || 'latest'}`}
      buttonClassName={layers.metricOff ? 'menu-button-off' : undefined}
      // A profile other than the latest is said: what's drawn is old
      summary={!replaying && profileLabel ? `GEX ${profileLabel}` : 'GEX'}
    >
      <div className="menu-row">
        <label htmlFor="profile">profile</label>
        <select
          id="profile"
          value={replaying ? '' : profileLabel}
          disabled={replaying}
          onChange={(event) => onProfile(event.target.value)}
        >
          <option value="">{replaying ? 'replay clock' : 'latest'}</option>
          {profileLabels.map((label) => (
            <option key={label}>{label}</option>
          ))}
        </select>
      </div>
      <div className="menu-row">
        <span id="gex-metric">metric</span>
        <div className="menu-segmented" role="group" aria-labelledby="gex-metric">
          {METRICS.map((option) => (
            <button
              type="button"
              key={option}
              aria-pressed={!layers.metricOff && (layers.composite || option === metric)}
              onClick={() =>
                onMetric(
                  pressMetric({ metric, composite: layers.composite, off: layers.metricOff }, option),
                )
              }
            >
              {option}
            </button>
          ))}
        </div>
      </div>
      <fieldset className="menu-group">
        <legend>show</legend>
        <MenuSwitch
          checked={layers.bars}
          disabled={layers.metricOff}
          onChange={(bars) => onLayers({ ...layers, bars })}
          sample={
            layers.composite ? (
              <span className="menu-bar menu-bar-composite" />
            ) : (
              <span className="menu-bar" style={{ background: `var(${colors.bar})` }} />
            )
          }
        >
          bars
        </MenuSwitch>
        {MAJOR_STYLES.map((style, index) => (
          <MenuSwitch
            key={style}
            checked={layers.majors[index]}
            disabled={layers.metricOff}
            onChange={(on) => {
              const majors: GexLayers['majors'] = [...layers.majors]
              majors[index] = on
              onLayers({ ...layers, majors })
            }}
            sample={<LineSample color={colors.major} style={style} />}
          >
            majors{' '}
            {dtes[index] !== undefined ? `${dtes[index]}DTE` : `${ORDINALS[index]} exp.`}
          </MenuSwitch>
        ))}
        <MenuSwitch
          checked={layers.zeroGamma}
          // Not drawn with both metrics, nor with neither
          disabled={layers.composite || layers.metricOff}
          onChange={(zeroGamma) => onLayers({ ...layers, zeroGamma })}
          sample={<LineSample color="--zero-gamma" style="dotted" />}
        >
          zero gamma and zones{layers.composite && ' · one metric only'}
        </MenuSwitch>
        <MenuSwitch
          checked={layers.expectedMove}
          onChange={(expectedMove) => onLayers({ ...layers, expectedMove })}
          sample={<LineSample color="--expected-move" style="dotted" />}
        >
          expected move
        </MenuSwitch>
      </fieldset>
    </Menu>
  )
}
