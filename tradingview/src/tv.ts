// Everything the extension uses of TradingView's page, in one place: window.TradingViewApi is
// internal and undocumented (spec 59), so a TradingView update that changes it should only need
// changes here.

interface TvPriceScale {
  getVisiblePriceRange(): { from: number; to: number } | null
  priceToCoordinate(price: number): number | null
}

interface TvPane {
  hasMainSeries(): boolean
  getMainSourcePriceScale(): TvPriceScale | null
}

/** A price line of TradingView's trading module: a line with a text box and its price on the scale */
export interface TvPriceLine {
  setPrice(price: number): TvPriceLine
  setText(text: string): TvPriceLine
  setQuantity(quantity: string): TvPriceLine
  setExtendLeft(extend: boolean): TvPriceLine
  setLineLength(length: number, unit: 'percentage' | 'pixel'): TvPriceLine
  setLineColor(color: string): TvPriceLine
  /** 0 solid, 1 dotted, 2 dashed */
  setLineStyle(style: number): TvPriceLine
  setLineWidth(width: number): TvPriceLine
  setBodyTextColor(color: string): TvPriceLine
  setBodyBorderColor(color: string): TvPriceLine
  setBodyBackgroundColor(color: string): TvPriceLine
  setBodyFont(font: string): TvPriceLine
  setQuantityBorderColor(color: string): TvPriceLine
  setQuantityBackgroundColor(color: string): TvPriceLine
  remove(): void
}

/** What the extension reads of a chart's look: private (_chartWidget), so each read may fail */
interface TvChartWidget {
  /** The chart's own element, its panes inside */
  _mainDiv?: HTMLElement
  model(): { model(): { backgroundColor(): { value(): string } } }
  backgroundBasedTheme(): { value(): string }
}

export interface TvChart {
  _chartWidget?: TvChartWidget
  id(): string
  symbol(): string
  resolution(): string
  getPanes(): TvPane[]
  createPositionLine(): TvPriceLine | Promise<TvPriceLine>
}

export interface TvApi {
  activeChart(): TvChart
  /** A layout's charts, from 0 */
  chartsCount(): number
  chart(index: number): TvChart
}

/** A chart of the layout */
export interface ChartRef {
  id: string
  chart: TvChart
  active: boolean
}

declare global {
  interface Window {
    TradingViewApi?: Partial<TvApi>
  }
}

/** TradingView's chart API, if the page has it */
export function chartApi(): TvApi | null {
  const api = window.TradingViewApi
  return api && typeof api.activeChart === 'function' ? (api as TvApi) : null
}

/** The layout's charts, or the active one alone; also the active one alone if TradingView no longer
 * gives the others */
export function charts(api: TvApi, all: boolean): ChartRef[] {
  let active: ChartRef
  try {
    const chart = api.activeChart()
    active = { id: String(chart.id()), chart, active: true }
  } catch {
    // A chart being built or torn down
    return []
  }
  if (!all) return [active]
  try {
    return Array.from({ length: api.chartsCount() }, (_, index) => {
      const chart = api.chart(index)
      const id = String(chart.id())
      return { id, chart, active: id === active.id }
    })
  } catch {
    return [active]
  }
}

/** A chart's symbol ("BATS:SPY"), or null while it has none */
export function chartSymbol(chart: TvChart): string | null {
  try {
    return chart.symbol() || null
  } catch {
    return null
  }
}

/** A chart's interval ("5", "240", "1D"), or null while it has none */
export function chartResolution(chart: TvChart): string | null {
  try {
    return chart.resolution() || null
  } catch {
    return null
  }
}

/** A chart's pane with the candles, and its place among the chart's panes */
function mainPane(chart: TvChart): { pane: TvPane; index: number } | null {
  try {
    const panes = chart.getPanes()
    const index = panes.findIndex((pane) => pane.hasMainSeries())
    return index < 0 ? null : { pane: panes[index], index }
  } catch {
    return null
  }
}

/**
 * The element over a chart's pane with the candles, where the extension draws. It comes from the
 * chart's private element (_mainDiv): should TradingView change it, the active chart is still found
 * by the page's classes and the others get none.
 */
export function chartPane({ chart, active }: ChartRef): HTMLElement | null {
  const index = mainPane(chart)?.index ?? 0
  let own: NodeListOf<HTMLElement> | undefined
  try {
    own = chart._chartWidget?._mainDiv?.querySelectorAll<HTMLElement>('.chart-gui-wrapper')
  } catch {
    // Not an element any more
  }
  if (own?.length) return own[index] ?? own[0]
  if (!active) return null
  const wrappers = document.querySelectorAll<HTMLElement>('.chart-container.active .chart-gui-wrapper')
  return wrappers[index] ?? wrappers[0] ?? document.querySelector<HTMLElement>('.chart-gui-wrapper')
}

/** The price scale of a chart's candles: where a price is, from the pane's top */
export interface Scale {
  y(price: number): number | null
}

/** A chart's price scale, null until it shows a range of prices */
export function chartScale(chart: TvChart): Scale | null {
  const scale = mainPane(chart)?.pane.getMainSourcePriceScale()
  if (!scale) return null
  try {
    if (!scale.getVisiblePriceRange()) return null
    return {
      y: (price) => {
        try {
          return scale.priceToCoordinate(price)
        } catch {
          return null
        }
      },
    }
  } catch {
    return null
  }
}

/** A new price line on chart; it draws nothing until given a price */
export async function createPriceLine(chart: TvChart): Promise<TvPriceLine | null> {
  try {
    return await chart.createPositionLine()
  } catch {
    return null
  }
}

/**
 * A chart's background color and TradingView's light/dark reading of it. Both come from the chart's
 * private widget (_chartWidget), not the API: each is null if TradingView changed it, and the theme
 * falls back on the site's (isDarkTheme).
 */
export function chartBackground(chart: TvChart | null): { background: string | null; basedTheme: string | null } {
  let widget: TvChartWidget | undefined
  try {
    widget = chart?._chartWidget
  } catch {
    // A chart being built or torn down
  }
  const read = (get: () => unknown): string | null => {
    try {
      const value = get()
      return typeof value === 'string' && value ? value : null
    } catch {
      return null
    }
  }
  return {
    background: read(() => widget?.model().model().backgroundColor().value()),
    basedTheme: read(() => widget?.backgroundBasedTheme().value()),
  }
}

/** Whether TradingView shows its dark theme */
export function isDarkTheme(): boolean {
  return document.documentElement.classList.contains('theme-dark')
}
