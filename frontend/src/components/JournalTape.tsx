import { formatPnlParts } from '../account.ts'
import { dayET } from '../time.ts'
import { formatR, type TapeBar } from '../tradeJournal.ts'

// The chart's height in its own units, and the fewest places across, so a few trades aren't huge bars
const HEIGHT = 100
const PLACES = 40

/** Each trade's result in R, oldest first: the streaks, and how large the wins and losses are. */
export function JournalTape({ bars }: { bars: readonly TapeBar[] }) {
  const rs = bars.map(({ r }) => r ?? 0)
  // At least 1R each way, so the zero line and the stop's size always read
  const top = Math.max(1, ...rs)
  const bottom = Math.min(-1, ...rs)
  const y = (r: number) => ((top - r) / (top - bottom)) * HEIGHT
  const places = Math.max(PLACES, bars.length)
  const unsized = bars.filter(({ r }) => r === null).length
  return (
    <figure className="journal-tape">
      <figcaption>
        <span>Result of each trade, oldest first</span>
        {unsized > 0 && <span>Dots had no stop</span>}
      </figcaption>
      <div className="journal-tape-plot">
        <svg
          viewBox={`0 0 ${places} ${HEIGHT}`}
          preserveAspectRatio="none"
          role="img"
          aria-label={`Result in R of ${bars.length} trades, from ${formatR(Math.min(...rs))} to ${formatR(Math.max(...rs))}`}
        >
          <line className="journal-tape-stop" x1="0" x2={places} y1={y(-1)} y2={y(-1)} />
          <line className="journal-tape-zero" x1="0" x2={places} y1={y(0)} y2={y(0)} />
          {bars.map(({ trade, outcome, r }, n) => (
            <g key={trade.id} className={`journal-tape-${outcome}`}>
              <title>
                {[
                  `${trade.symbol}, ${dayET(trade.closed!)}`,
                  formatPnlParts(trade.pnl, null).amount,
                  r === null ? 'No stop' : formatR(r),
                ].join('\n')}
              </title>
              {/* All the column, to be hovered */}
              <rect className="journal-tape-hit" x={n} width="1" y="0" height={HEIGHT} />
              {r === null ? (
                <line x1={n + 0.5} x2={n + 0.5} y1={y(0)} y2={y(0)} />
              ) : (
                <rect x={n + 0.15} width="0.7" y={Math.min(y(r), y(0))} height={Math.max(1, Math.abs(y(r) - y(0)))} />
              )}
            </g>
          ))}
        </svg>
        <span style={{ top: `${(y(0) / HEIGHT) * 100}%` }}>0R</span>
        <span style={{ top: `${(y(-1) / HEIGHT) * 100}%` }}>−1R</span>
      </div>
    </figure>
  )
}
