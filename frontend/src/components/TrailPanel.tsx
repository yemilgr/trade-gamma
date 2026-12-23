import { saveTrailSettings, TRAIL_MODES, typedValue, valueProblem, type TrailSettings } from '../trail.ts'

/**
 * The panel of the armed trail (spec 74), over the chart: how the next click's
 * stop will trail. What is chosen is kept; a click on the chart places it
 * without touching this.
 */
export function TrailPanel({ settings }: { settings: TrailSettings }) {
  const { mode, values } = settings
  const unusable = Number.isNaN(typedValue(settings))
  return (
    <div className="trail-panel" role="group" aria-label="Trailing stop">
      <span className="trail-panel-label">Mode</span>
      <div className="menu-segmented menu-segmented-compact" role="group" aria-label="Trail mode">
        {TRAIL_MODES.map((one) => (
          <button key={one} type="button" aria-pressed={one === mode} onClick={() => saveTrailSettings({ ...settings, mode: one })}>
            {one}
          </button>
        ))}
      </div>
      <label className="trail-panel-label">
        Value
        <input
          className="trail-panel-value"
          inputMode="decimal"
          placeholder="From click"
          value={values[mode]}
          aria-invalid={unusable}
          title={unusable ? valueProblem(mode) : undefined}
          onChange={(event) => saveTrailSettings({ ...settings, values: { ...values, [mode]: event.target.value } })}
        />
      </label>
    </div>
  )
}
