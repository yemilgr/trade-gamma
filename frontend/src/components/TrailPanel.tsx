import { useEffect } from 'react'
import { INTERVALS, type Interval } from '../interval.ts'
import {
  chosenInterval,
  FACTORY,
  MODE_NAMES,
  moveOf,
  saveTrailSettings,
  TRAIL_MODES,
  trailIntervalOf,
  typedStart,
  usesCandles,
  valueOf,
  valueProblem,
  type TrailMove,
  type TrailSettings,
  type TrailStart,
} from '../trail.ts'
import type { TrailMode } from '../types.ts'

type Props = {
  mode: TrailMode
  value: string
  placeholder?: string
  onMode: (mode: TrailMode) => void
  onValue: (value: string) => void
  move: TrailMove
  onMove: (move: TrailMove) => void
  // Of the candles it works from, shown only if it does
  interval: Interval
  onInterval: (interval: Interval) => void
  // When it starts; null: it has started, which there's no going back on
  start: TrailStart | null
  startText: string
  startPlaceholder?: string
  onStart: (start: TrailStart) => void
  onStartText: (text: string) => void
}

/** The fields of how a trail trails (spec 74), as the armed panel and a trail's dialog show them. */
export function TrailFields(props: Props) {
  const { mode, value, start, startText, interval } = props
  const unusable = Number.isNaN(valueOf(mode, value))
  const move = moveOf(mode, props.move)
  return (
    <>
      <span className="trail-panel-label">Mode</span>
      <div className="menu-segmented menu-segmented-names" role="group" aria-label="Trail mode">
        {TRAIL_MODES.map((one) => (
          <button key={one} type="button" aria-pressed={one === mode} onClick={() => props.onMode(one)}>
            {MODE_NAMES[one]}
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
      <span className="trail-panel-label">
        Move
        <div className="menu-segmented menu-segmented-names" role="group" aria-label="Trail move">
          <button
            type="button"
            aria-pressed={move === 'live'}
            disabled={mode === 'candles'}
            title={mode === 'candles' ? 'Candles move at each candle close' : undefined}
            onClick={() => props.onMove('live')}
          >
            Live
          </button>
          <button type="button" aria-pressed={move === 'close'} onClick={() => props.onMove('close')}>
            Candle close
          </button>
        </div>
      </span>
      {usesCandles(mode, move) && (
        <label className="trail-panel-label">
          Interval
          <select
            className="trail-panel-select"
            value={interval}
            onChange={(event) => props.onInterval(event.target.value as Interval)}
          >
            {INTERVALS.filter((one) => one !== '1d').map((one) => (
              <option key={one} value={one}>
                {one}
              </option>
            ))}
          </select>
        </label>
      )}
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
export function TrailPanel({
  settings,
  startText,
  chart,
  chosen,
}: {
  settings: TrailSettings
  startText: string
  // The chart's interval, and the one chosen instead
  chart: Interval
  chosen: Interval | ''
}) {
  const { mode, values, move } = settings
  const interval = trailIntervalOf(chart, chosen)
  // A choice is of this arming only: the next is the chart's again
  useEffect(() => () => chosenInterval.set(''), [])
  return (
    <div className="trail-panel" role="group" aria-label="Trailing stop">
      <TrailFields
        mode={mode}
        value={values[mode]}
        placeholder={FACTORY[mode] ?? 'From click'}
        onMode={(one) => saveTrailSettings({ ...settings, mode: one })}
        onValue={(value) => saveTrailSettings({ ...settings, values: { ...values, [mode]: value } })}
        move={move}
        onMove={(one) => saveTrailSettings({ ...settings, move: one })}
        interval={interval}
        onInterval={chosenInterval.set}
        start={settings.start}
        startText={startText}
        startPlaceholder="Mirrors stop"
        onStart={(start) => saveTrailSettings({ ...settings, start })}
        onStartText={typedStart.set}
      />
    </div>
  )
}
