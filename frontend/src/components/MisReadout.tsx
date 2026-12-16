import { Fragment, memo, useEffect, useState, useSyncExternalStore } from 'react'
import type { ScoreSession } from '../internals.ts'
import type { InternalsSource } from '../internalsFeed.ts'
import { MIS_NOT_LOADED, misReading, nextChange, type MisNotice } from '../mis.ts'

const nowInSeconds = () => Date.now() / 1000

/** The time now, as of the last change by the clock alone of what's read of a session (nextChange). */
function useSessionClock(session: ScoreSession | null): number {
  const [now, setNow] = useState(nowInSeconds)
  const next = session && nextChange(session, now)
  useEffect(() => {
    if (next === null) return
    // Already past in a session that opened since it last looked; and a timer can be early
    const timer = window.setTimeout(() => setNow(Math.max(next, nowInSeconds())), (next - nowInSeconds()) * 1000)
    return () => window.clearTimeout(timer)
  }, [next])
  return now
}

type Props = {
  // Where the session is read from: it re-renders as that changes, and nothing else with it
  source: InternalsSource
  // The components have a line each in the panel: their names take its color
  lines: boolean
  // Told what the panel is to say, null with nothing: the one the reading goes with
  onNotice: (notice: MisNotice | null) => void
}

/**
 * The Market Internals Score in a chart's legend (spec 65): `MIS NYSE BULL
 * +63 TICK +72 · ADD +55 · VOLD +61 TRIN 0.78`, each number in its sign's
 * color but for the TRIN, no part of the score. Memoized, with props that don't change: a price tick, which
 * re-renders the chart's legend, doesn't reach it.
 */
export const MisReadout = memo(function MisReadout({ source, lines, onNotice }: Props) {
  const view = useSyncExternalStore(source.subscribe, source.view)
  const failed = useSyncExternalStore(source.subscribe, source.failed)
  // A session not followed live stands at a minute of its own: no clock changes it
  const now = useSessionClock(view && view.at === undefined ? view.session : null)
  const reading = view && misReading(view, now)
  const notice = reading ? reading.notice : failed ? MIS_NOT_LOADED : null
  const scored = reading !== null && reading.score !== null
  useEffect(() => {
    if (notice === null) return
    onNotice({ text: notice, scored })
    return () => onNotice(null)
  }, [notice, scored, onNotice])
  if (!reading) {
    return (
      <div className="legend-mis">
        <span className="legend-mis-name">MIS</span>{' '}
        <span className="mis-flat">{failed ? 'NO DATA' : 'loading…'}</span>
      </div>
    )
  }
  const { market, state, tone, score, components, trin, note } = reading
  return (
    <div className="legend-mis">
      <span className="legend-mis-name">MIS {market}</span>
      <span className={`legend-mis-score mis-${tone}`}>
        {state}
        {score && <span className={`mis-${score.tone}`}> {score.text}</span>}
      </span>
      {components.length > 0 && (
        <span>
          {components.map(({ id, label, text, tone }, i) => (
            <Fragment key={id}>
              {i > 0 && <span className="mis-none"> · </span>}
              <span style={lines ? { color: `var(--mis-${id})` } : undefined}>{label}</span>{' '}
              <span className={`mis-${tone}`}>{text}</span>
            </Fragment>
          ))}
        </span>
      )}
      {trin !== null && (
        <span title="Not part of the score. Under 1 the volume goes with the advancing stocks, over 1 with the declining ones">
          TRIN <span className="mis-none">{trin}</span>
        </span>
      )}
      {note && <span className="mis-none">{note}</span>}
    </div>
  )
})
