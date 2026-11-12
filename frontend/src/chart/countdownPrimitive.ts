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

/** Room, in px, from the middle of the price label to where the counter's text starts. */
const BELOW_LABEL = 17
const FONT = '600 10px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'

/** Where the counter's text goes: under the label at `y`, kept inside the pane. */
export function counterY(y: number, height: number): number {
  return Math.min(y + BELOW_LABEL, height - 6)
}

/**
 * The candle's countdown, in the price axis right under the SPOT label, in a
 * font a little smaller than the label's. It follows the price and the scale's
 * zoom and drag, since it's drawn on each repaint from the price's coordinate.
 */
export class CountdownPrimitive implements ISeriesPrimitive<Time> {
  private text: string | null = null
  private price: number | null = null
  private color: string
  private series: ISeriesApi<SeriesType> | null = null
  private requestUpdate: (() => void) | null = null
  private readonly views: readonly IPrimitivePaneView[]

  constructor(color: string) {
    this.color = color
    this.views = [{ zOrder: () => 'top', renderer: () => ({ draw: (t) => this.draw(t) }) }]
  }

  /** The text (none hides it), from the countdown. */
  setText(text: string | null) {
    this.text = text
    this.requestUpdate?.()
  }

  /** The price the label stands at. */
  setPrice(price: number | null) {
    this.price = price
    this.requestUpdate?.()
  }

  /** The text's color, from the theme. */
  setColor(color: string) {
    this.color = color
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

  priceAxisPaneViews() {
    return this.views
  }

  private draw(target: Target) {
    const { series, text, price } = this
    if (!series || text === null || price === null) return
    const y = series.priceToCoordinate(price)
    if (y === null) return
    target.useMediaCoordinateSpace(({ context, mediaSize }) => {
      context.font = FONT
      context.fillStyle = this.color
      context.textAlign = 'center'
      context.textBaseline = 'middle'
      context.fillText(text, mediaSize.width / 2, counterY(y, mediaSize.height))
    })
  }
}
