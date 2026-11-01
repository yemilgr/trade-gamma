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

/**
 * The background on each side of the zero gamma, under everything else: the
 * positive gamma zone above it, the negative one below. It follows the price
 * scale's zoom and scroll.
 */
export class GammaZonesPrimitive implements ISeriesPrimitive<Time> {
  private zeroGamma: number | null = null
  private series: ISeriesApi<SeriesType, Time> | null = null
  private requestUpdate: (() => void) | null = null
  private readonly views: readonly IPrimitivePaneView[]
  private positive: string
  private negative: string

  constructor(positive: string, negative: string) {
    this.positive = positive
    this.negative = negative
    this.views = [{ zOrder: () => 'bottom', renderer: () => ({ draw: (t) => this.draw(t) }) }]
  }

  /** The zones' colors, from the theme. */
  setColors(positive: string, negative: string) {
    this.positive = positive
    this.negative = negative
    this.requestUpdate?.()
  }

  /** Split the background at this price, or don't tint it. */
  setZeroGamma(price: number | null) {
    this.zeroGamma = price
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
    const { series, zeroGamma } = this
    if (!series || zeroGamma === null) return
    const coordinate = series.priceToCoordinate(zeroGamma)
    if (coordinate === null) return
    target.useMediaCoordinateSpace(({ context, mediaSize }) => {
      // Off screen, one zone fills the pane
      const y = Math.min(Math.max(coordinate, 0), mediaSize.height)
      context.fillStyle = this.positive
      context.fillRect(0, 0, mediaSize.width, y)
      context.fillStyle = this.negative
      context.fillRect(0, y, mediaSize.width, mediaSize.height - y)
    })
  }
}
