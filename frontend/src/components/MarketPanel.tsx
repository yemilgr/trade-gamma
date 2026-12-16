import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent } from 'react'
import { MisChart } from '../chart/misChart.ts'
import type { CrosshairSync } from '../crosshair.ts'
import { fontFamily, type FontId } from '../font.ts'
import { MIS_MARKETS } from '../internals.ts'
import type { InternalsSource } from '../internalsFeed.ts'
import { clampPanelHeight, type MisNotice, type MisPrefs } from '../mis.ts'
import type { ThemeId } from '../theme.ts'
import { dayET } from '../time.ts'
import { CloseGlyph } from './icons.tsx'
import { MisReadout } from './MisReadout.tsx'

// The panel is no chart of the layout: no index of one
const CROSSHAIR_ID = -1

const KEY_STEP = 20

type Props = {
  // The session shown: the one in progress, a past one, or a replay's
  source: InternalsSource
  // Its date, if it isn't the one in progress
  session: string | null
  prefs: MisPrefs
  onPrefs: (prefs: MisPrefs) => void
  crosshairs: CrosshairSync
  theme: ThemeId
  font: FontId
}

/**
 * The market panel (spec 68): the Market Internals Score once for the page,
 * under the charts, open with its chart or folded to its reading. A minute of
 * the internals redraws it and nothing else of the page.
 */
export function MarketPanel({ source, session, prefs, onPrefs, crosshairs, theme, font }: Props) {
  const [notice, setNotice] = useState<MisNotice | null>(null)
  // The height while the edge is being dragged
  const [dragged, setDragged] = useState<number | null>(null)
  const drag = useRef<{ startY: number; startHeight: number } | null>(null)
  const [windowHeight, setWindowHeight] = useState(window.innerHeight)
  useEffect(() => {
    const onResize = () => setWindowHeight(window.innerHeight)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  const height = clampPanelHeight(dragged ?? prefs.height, windowHeight)

  const startDrag = (event: PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { startY: event.clientY, startHeight: height }
  }
  const moveDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return
    // Up makes it taller
    const { startY, startHeight } = drag.current
    setDragged(clampPanelHeight(startHeight + startY - event.clientY, windowHeight))
  }
  const endDrag = () => {
    if (!drag.current) return
    drag.current = null
    if (dragged !== null) onPrefs({ ...prefs, height: dragged })
    setDragged(null)
  }
  const keyResize = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === 'ArrowUp' ? KEY_STEP : event.key === 'ArrowDown' ? -KEY_STEP : 0
    if (step === 0) return
    event.preventDefault()
    onPrefs({ ...prefs, height: clampPanelHeight(height + step, windowHeight) })
  }

  return (
    <section className="market-panel" aria-label="Market">
      {prefs.open && (
        <div
          className="market-resize"
          role="separator"
          aria-orientation="horizontal"
          aria-label="Resize market panel"
          aria-valuenow={height}
          tabIndex={0}
          onPointerDown={startDrag}
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onKeyDown={keyResize}
        />
      )}
      <div className="market-head">
        <button
          type="button"
          className="account-toggle"
          aria-expanded={prefs.open}
          aria-label={prefs.open ? 'Fold market panel' : 'Unfold market panel'}
          title={prefs.open ? 'Fold' : 'Unfold'}
          onClick={() => onPrefs({ ...prefs, open: !prefs.open })}
        >
          {prefs.open ? '▾' : '▸'}
        </button>
        <MisReadout source={source} lines={prefs.open && prefs.components} onNotice={setNotice} />
        {session !== null && <span className="market-date">{dayET(Date.parse(`${session}T17:00:00Z`) / 1000)}</span>}
        <div className="market-options">
          <div className="menu-segmented menu-segmented-names" role="group" aria-label="MIS market">
            {MIS_MARKETS.map((market) => (
              <button
                type="button"
                key={market}
                title={market === 'Both' ? 'NYSE and NASDAQ, half each' : market}
                aria-pressed={market === prefs.market}
                onClick={() => onPrefs({ ...prefs, market })}
              >
                {market}
              </button>
            ))}
          </div>
          <div className="menu-segmented menu-segmented-names">
            <button
              type="button"
              title="A line for each component of the score"
              aria-pressed={prefs.components}
              onClick={() => onPrefs({ ...prefs, components: !prefs.components })}
            >
              Component lines
            </button>
          </div>
          <button
            type="button"
            className="account-toggle"
            aria-label="Close market panel"
            title="Close"
            onClick={() => onPrefs({ ...prefs, shown: false })}
          >
            <CloseGlyph />
          </button>
        </div>
      </div>
      {prefs.open && (
        <MarketChart
          source={source}
          height={height}
          components={prefs.components}
          notice={notice}
          crosshairs={crosshairs}
          theme={theme}
          font={font}
        />
      )}
    </section>
  )
}

type ChartProps = {
  source: InternalsSource
  height: number
  components: boolean
  notice: MisNotice | null
  crosshairs: CrosshairSync
  theme: ThemeId
  font: FontId
}

function MarketChart({ source, height, components, notice, crosshairs, theme, font }: ChartProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const chartRef = useRef<MisChart | null>(null)
  // The one in view says whose ticker it is by its date alone: no price, no ticker
  const view = useSyncExternalStore(source.subscribe, source.view)
  const shown = view !== null

  useEffect(() => {
    const chart = new MisChart(containerRef.current!, (time) =>
      crosshairs.publish(CROSSHAIR_ID, time === null ? null : { time, symbol: '', price: null }),
    )
    chartRef.current = chart
    const unlisten = crosshairs.listen(CROSSHAIR_ID, (at) => chart.showCrosshair(at?.time ?? null))
    return () => {
      unlisten()
      chartRef.current = null
      chart.remove()
    }
  }, [crosshairs])

  // The whole score on each change of session or look, then only what each
  // message of the internals changes
  useEffect(() => {
    const chart = chartRef.current!
    chart.setLook(fontFamily(), components)
    const draw = (from: number | null) => {
      const now = source.view()
      if (now) chart.draw(now.session, from)
      else chart.clear()
    }
    draw(null)
    return source.subscribe(draw)
  }, [source, components, theme, font])

  useEffect(() => {
    chartRef.current!.setNotice(notice, fontFamily())
  }, [notice, theme, font, shown])

  return <div className="market-chart" ref={containerRef} style={{ height }} />
}
