import type { Level } from '../chart/levels.ts'
import { dayTimeET } from '../time.ts'

type Props = {
  // The chart's ticker and interval: SPY · 5m
  title: string
  // When the profile shown was taken (ISO-8601), live or not; null with none
  profileTs: string | null
  // Why the chart or its profile failed to load, over its notices
  error: string | null
  // What's being loaded while it is, else what to know about what's shown
  notices: string[]
  // The major levels on the chart
  levels: Level[]
}

/**
 * The chart's legend, at its top left: its ticker and interval, when its
 * profile was taken, its error or notices, and a label for each major
 * level with a sample of its line.
 */
export function Legend({ title, profileTs, error, notices, levels }: Props) {
  return (
    <div className="legend">
      <div className="legend-head">
        <span className="legend-title">{title}</span>
        {profileTs && <span className="legend-time">GEX · {dayTimeET(profileTs)} ET</span>}
        {error ? (
          <span className="legend-error" role="alert" title={error}>
            {error}
          </span>
        ) : (
          notices.length > 0 && <span className="legend-notice">{notices.join(' · ')}</span>
        )}
      </div>
      {levels.length > 0 && (
        <ul className="legend-levels">
          {levels.map((level) => (
            <li key={level.label} className="legend-item">
              <span
                className={`legend-line legend-line-${level.style}`}
                style={{ color: `var(${level.color})` }}
              />
              {level.label}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
