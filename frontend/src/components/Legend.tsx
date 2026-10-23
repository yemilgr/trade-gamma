import { TONE_COLORS, type Level } from '../chart/levels.ts'

/** A label for each major level on the chart, with a sample of its line. */
export function Legend({ levels }: { levels: Level[] }) {
  if (!levels.length) return null

  return (
    <ul className="legend">
      {levels.map((level) => (
        <li key={level.label} className="legend-item">
          <span
            className={`legend-line legend-line-${level.style}`}
            style={{ color: `var(${TONE_COLORS[level.tone]})` }}
          />
          {level.label}
        </li>
      ))}
    </ul>
  )
}
