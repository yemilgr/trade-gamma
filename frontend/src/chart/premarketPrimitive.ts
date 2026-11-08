import type {
  IChartApi,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesPrimitive,
  SeriesAttachedParameter,
  Time,
} from 'lightweight-charts'
import type { Band } from '../premarket.ts'

type Target = Parameters<IPrimitivePaneRenderer['draw']>[0]

/** A band's horizontal extent in the pane, in pixels. */
export type Span = { x0: number; x1: number }

/**
 * The horizontal span of each band: from half a bar before its first candle to
 * half a bar after its last, cut at the pane's edges. A band the chart has no
 * place for, or wholly out of the pane, has none.
 */
export function bandSpans(
  bands: readonly Band[],
  xOf: (time: number) => number | null,
  barSpacing: number,
  width: number,
): Span[] {
  const half = barSpacing / 2
  const spans: Span[] = []
  for (const { from, to } of bands) {
    const first = xOf(from)
    const last = xOf(to)
    if (first === null || last === null) continue
    const x0 = Math.max(0, first - half)
    const x1 = Math.min(width, last + half)
    if (x1 > x0) spans.push({ x0, x1 })
  }
  return spans
}

/**
 * The pre-market hours' background (spec 30): a full-height rectangle for each
 * stretch of pre-market candles, under everything else, as TradingView draws it.
 */
export class PremarketPrimitive implements ISeriesPrimitive<Time> {
  private bands: readonly Band[] = []
  private chart: IChartApi | null = null
  private requestUpdate: (() => void) | null = null
  private readonly views: readonly IPrimitivePaneView[]
  private color: string

  constructor(color: string) {
    this.color = color
    this.views = [{ zOrder: () => 'bottom', renderer: () => ({ draw: (t) => this.draw(t) }) }]
  }

  /** The band's color, from the theme. */
  setColor(color: string) {
    this.color = color
    this.requestUpdate?.()
  }

  /** The stretches to shade; none hides it. */
  setBands(bands: readonly Band[]) {
    this.bands = bands
    this.requestUpdate?.()
  }

  attached({ chart, requestUpdate }: SeriesAttachedParameter<Time>) {
    this.chart = chart
    this.requestUpdate = requestUpdate
  }

  detached() {
    this.chart = null
    this.requestUpdate = null
  }

  paneViews() {
    return this.views
  }

  private draw(target: Target) {
    const { chart, bands } = this
    if (!chart || bands.length === 0) return
    const timeScale = chart.timeScale()
    const barSpacing = timeScale.options().barSpacing
    target.useMediaCoordinateSpace(({ context, mediaSize }) => {
      const spans = bandSpans(
        bands,
        (time) => timeScale.timeToCoordinate(time as Time),
        barSpacing,
        mediaSize.width,
      )
      context.fillStyle = this.color
      for (const { x0, x1 } of spans) context.fillRect(x0, 0, x1 - x0, mediaSize.height)
    })
  }
}

