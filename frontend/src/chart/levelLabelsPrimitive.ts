import type {
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  SeriesAttachedParameter,
  SeriesType,
  Time,
} from 'lightweight-charts'

type Target = Parameters<IPrimitivePaneRenderer['draw']>[0]

// A pill with a level's label, at its price
export type LevelLabel = { price: number; text: string; color: string }

// Gap, in pixels, between a pill and the left edge of the chart, or the
// pill before it at the same height
const EDGE_MARGIN = 6
const GAP = 4
// A pill's height and the space either side of its text, in pixels
const HEIGHT = 18
const PADDING = 7
const FONT = "600 11px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"

/**
 * Labels for price lines on the left edge of a series' chart, as pills over
 * the lines, the candles and the GEX profile. Each sits at its price on the
 * series' price scale, so it follows its zoom and scroll.
 */
export class LevelLabelsPrimitive implements ISeriesPrimitive<Time> {
  private labels: LevelLabel[] = []
  private series: ISeriesApi<SeriesType, Time> | null = null
  private requestUpdate: (() => void) | null = null
  private readonly views: readonly IPrimitivePaneView[]
  private background: string

  constructor(background: string) {
    this.background = background
    this.views = [
      { zOrder: () => 'top', renderer: () => ({ draw: (target) => this.draw(target) }) },
    ]
  }

  /** The pills' text color, over each label's own, from the theme. */
  setBackground(background: string) {
    this.background = background
    this.requestUpdate?.()
  }

  /** Draw these labels instead of the last ones. */
  setLabels(labels: LevelLabel[]) {
    this.labels = labels
    this.requestUpdate?.()
  }

  attached({ series, requestUpdate }: SeriesAttachedParameter<Time>) {
    this.series = series
    this.requestUpdate = requestUpdate
  }

  detached() {
    this.series = null
    this.requestUpdate = null
  }

  paneViews() {
    return this.views
  }

  private draw(target: Target) {
    const series = this.series
    if (!series) return
    target.useMediaCoordinateSpace(({ context }) => {
      context.font = FONT
      context.textBaseline = 'middle'
      context.lineWidth = 1
      // Pills that would overlap go side by side, in order
      const drawn: { top: number; right: number }[] = []
      for (const label of this.labels) {
        const y = series.priceToCoordinate(label.price)
        if (y === null) continue
        const width = Math.ceil(context.measureText(label.text).width) + 2 * PADDING
        const top = Math.round(y - HEIGHT / 2)
        const beside = drawn.filter((pill) => Math.abs(pill.top - top) < HEIGHT)
        const left = Math.max(EDGE_MARGIN, ...beside.map((pill) => pill.right + GAP))
        drawn.push({ top, right: left + width })
        // Half-pixel offsets keep the 1 px border sharp
        context.beginPath()
        context.roundRect(left + 0.5, top + 0.5, width, HEIGHT, HEIGHT / 2)
        context.fillStyle = this.background
        context.fill()
        context.strokeStyle = label.color
        context.stroke()
        context.fillStyle = label.color
        context.fillText(label.text, left + PADDING, y)
      }
    })
  }
}
