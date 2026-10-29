import { useCallback, useRef, useState, type ReactNode } from 'react'
import type { GexLayers } from '../gexLayers.ts'
import type { Metric } from '../types.ts'
import { useDismiss } from './useDismiss.ts'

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

/** A switch for one of the GEX layers, with a sample of what it draws. */
function LayerSwitch({
  checked,
  onChange,
  sample,
  children,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  sample: ReactNode
  children: ReactNode
}) {
  return (
    <label className="gex-menu-layer">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      {sample}
      {children}
    </label>
  )
}

/** A line's sample, as in the legend. */
function LineSample({ color, style }: { color: string; style: 'dashed' | 'dotted' }) {
  return <span className={`legend-line legend-line-${style}`} style={{ color: `var(${color})` }} />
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
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)

  // Closed by a click elsewhere or Escape, not by a change inside
  useDismiss(open, root, useCallback(() => setOpen(false), []))

  const colors = SAMPLE_COLORS[metric]

  return (
    <div className="field gex-menu" ref={root}>
      <label htmlFor="gex">gex</label>
      <button
        type="button"
        id="gex"
        className="gex-menu-button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {metric} · {profileLabel || 'último'}
        <span className="gex-menu-caret" aria-hidden="true">
          ▾
        </span>
      </button>
      {open && (
        <div className="gex-menu-panel" role="dialog" aria-label="GEX">
          <div className="gex-menu-row">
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
          <div className="gex-menu-row">
            <span id="gex-metric">métrica</span>
            <div className="gex-menu-metrics" role="group" aria-labelledby="gex-metric">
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
          <fieldset className="gex-menu-layers">
            <legend>mostrar</legend>
            <LayerSwitch
              checked={layers.bars}
              onChange={(bars) => onLayers({ ...layers, bars })}
              sample={<span className="gex-menu-bar" style={{ background: `var(${colors.bar})` }} />}
            >
              barras
            </LayerSwitch>
            {MAJOR_STYLES.map((style, index) => (
              <LayerSwitch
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
              </LayerSwitch>
            ))}
            <LayerSwitch
              checked={layers.zeroGamma}
              onChange={(zeroGamma) => onLayers({ ...layers, zeroGamma })}
              sample={<LineSample color="--zero-gamma" style="dotted" />}
            >
              zero gamma y zonas
            </LayerSwitch>
            <LayerSwitch
              checked={layers.expectedMove}
              onChange={(expectedMove) => onLayers({ ...layers, expectedMove })}
              sample={<LineSample color="--expected-move" style="dotted" />}
            >
              movimiento esperado
            </LayerSwitch>
          </fieldset>
        </div>
      )}
    </div>
  )
}
