import { TRAIL_MODES, typedStart, typedValue, valueProblem, saveTrailSettings, type TrailSettings, type TrailStart } from '../trail.ts'
import type { TrailMode } from '../types.ts'

type Props = {
  mode: TrailMode
  value: string
  placeholder?: string
  onMode: (mode: TrailMode) => void
  onValue: (value: string) => void
  // When it starts; null: it has started, which there's no going back on
  start: TrailStart | null
  startText: string
  startPlaceholder?: string
  onStart: (start: TrailStart) => void
  onStartText: (text: string) => void
}

/** The fields of how a trail trails (spec 74), as the armed panel and a trail's dialog show them. */
export function TrailFields(props: Props) {
  const { mode, value, start, startText } = props
  const unusable = Number.isNaN(typedValue({ mode, values: { $: value, '%': value }, start: 'now' }))
  return (
    <>
      <span className="trail-panel-label">Mode</span>
      <div className="menu-segmented menu-segmented-compact" role="group" aria-label="Trail mode">
        {TRAIL_MODES.map((one) => (
          <button key={one} type="button" aria-pressed={one === mode} onClick={() => props.onMode(one)}>
            {one}
          </button>
        ))}
      </div>
      <label className="trail-panel-label">
        Value
        <input
          className="trail-panel-value"
          inputMode="decimal"
          placeholder={props.placeholder}
          value={value}
          aria-invalid={unusable}
          title={unusable ? valueProblem(mode) : undefined}
          onChange={(event) => props.onValue(event.target.value)}
        />
      </label>
      {start !== null && (
        <span className="trail-panel-label">
          Start
          <div className="menu-segmented menu-segmented-names" role="group" aria-label="Trail start">
            <button type="button" aria-pressed={start === 'now'} onClick={() => props.onStart('now')}>
              Now
            </button>
            <button type="button" aria-pressed={start === 'price'} onClick={() => props.onStart('price')}>
              At price
            </button>
          </div>
          {start === 'price' && (
            <input
              className="trail-panel-value"
              aria-label="Start price"
              inputMode="decimal"
              placeholder={props.startPlaceholder}
              value={startText}
              onChange={(event) => props.onStartText(event.target.value)}
            />
          )}
        </span>
      )}
    </>
  )
}

/**
 * The panel of the armed trail (spec 74), over the chart: how the next click's
 * stop will trail. What is chosen is kept; a click on the chart places it
 * without touching this.
 */
export function TrailPanel({ settings, startText }: { settings: TrailSettings; startText: string }) {
  const { mode, values } = settings
  return (
    <div className="trail-panel" role="group" aria-label="Trailing stop">
      <TrailFields
        mode={mode}
        value={values[mode]}
        placeholder="From click"
        onMode={(one) => saveTrailSettings({ ...settings, mode: one })}
        onValue={(value) => saveTrailSettings({ ...settings, values: { ...values, [mode]: value } })}
        start={settings.start}
        startText={startText}
        startPlaceholder="Mirrors stop"
        onStart={(start) => saveTrailSettings({ ...settings, start })}
        onStartText={typedStart.set}
      />
    </div>
  )
}
