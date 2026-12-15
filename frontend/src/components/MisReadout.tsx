import { Fragment, memo, useEffect, useState, useSyncExternalStore } from 'react'
import type { InternalsSource } from '../internalsFeed.ts'
import { misReading, nextChange } from '../mis.ts'

const nowInSeconds = () => Date.now() / 1000

/** The time now, as of the last change of the state by the clock in a session's bounds (nextChange). */
function useSessionClock(bounds: { open: number; close: number } | null): number {
  const [now, setNow] = useState(nowInSeconds)
  const open = bounds?.open
  const close = bounds?.close
  useEffect(() => {
    if (open === undefined || close === undefined) return
    let timer: number | undefined
    const look = () => {
      const at = nowInSeconds()
      setNow(at)
      const next = nextChange({ open, close }, at)
      if (next !== null) timer = window.setTimeout(look, (next - at) * 1000)
    }
    // At once: the bounds may be of a session that opened since it last looked
    timer = window.setTimeout(look)
    return () => window.clearTimeout(timer)
  }, [open, close])
  return now
}

type Props = {
  // Where the session is read from: it re-renders as that changes, and nothing else with it
  source: InternalsSource
  // The components have a line each in the panel: their names take its color
  lines: boolean
}

/**
 * The Market Internals Score in a chart's legend (spec 65): `MIS NYSE BULL
 * +64 TICK +72 · ADD +55 · VOLD +61 · TRIN +48`, each number in its sign's
 * color. Memoized, with props that don't change: a price tick, which
 * re-renders the chart's legend, doesn't reach it.
 */
export const MisReadout = memo(function MisReadout({ source, lines }: Props) {
  const view = useSyncExternalStore(source.subscribe, source.view)
  // A session not followed live stands at a minute of its own: no clock changes it
  const now = useSessionClock(view && view.at === undefined ? view.session : null)
  if (!view) {
    return (
      <div className="legend-mis">
        <span className="legend-mis-name">MIS</span> <span className="mis-flat">loading…</span>
      </div>
    )
  }
  const { market, state, tone, score, components, note } = misReading(view, now)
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
      {note && <span className="mis-none">{note}</span>}
    </div>
  )
})
