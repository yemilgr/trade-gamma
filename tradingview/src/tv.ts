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
  model(): { model(): { backgroundColor(): { value(): string } } }
  backgroundBasedTheme(): { value(): string }
}

interface TvChart {
  _chartWidget?: TvChartWidget
  id(): string
  symbol(): string
  resolution(): string
  getPanes(): TvPane[]
  createPositionLine(): TvPriceLine | Promise<TvPriceLine>
}

export interface TvApi {
  activeChart(): TvChart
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

/** The active chart's symbol ("BATS:SPY"), or null while it has none */
export function activeSymbol(api: TvApi): string | null {
  try {
    return api.activeChart().symbol() || null
  } catch {
    // A chart being built or torn down
    return null
  }
}

/** The active chart's interval ("5", "240", "1D"), or null while it has none */
export function activeResolution(api: TvApi): string | null {
  try {
    return api.activeChart().resolution() || null
  } catch {
    return null
  }
}

/** The active chart's pane with the candles, and its place among the chart's panes */
function mainPane(api: TvApi): { pane: TvPane; index: number } | null {
  try {
    const panes = api.activeChart().getPanes()
    const index = panes.findIndex((pane) => pane.hasMainSeries())
    return index < 0 ? null : { pane: panes[index], index }
  } catch {
    return null
  }
}

/** The element over the active chart's pane with the candles, where the extension draws */
export function activePane(api: TvApi | null): HTMLElement | null {
  const wrappers = document.querySelectorAll<HTMLElement>('.chart-container.active .chart-gui-wrapper')
  const index = api ? (mainPane(api)?.index ?? 0) : 0
  return wrappers[index] ?? wrappers[0] ?? document.querySelector<HTMLElement>('.chart-gui-wrapper')
}

/** The price scale of the active chart's candles: where a price is, from the pane's top */
export interface Scale {
  y(price: number): number | null
}

/** The active chart's price scale, null until it shows a range of prices */
export function activeScale(api: TvApi): Scale | null {
  const scale = mainPane(api)?.pane.getMainSourcePriceScale()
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

/** The active chart, which the level lines are drawn on, and its id among a layout's charts */
export function activeChart(api: TvApi): { chart: TvChart; id: string } | null {
  try {
    const chart = api.activeChart()
    return { chart, id: String(chart.id()) }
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
 * The active chart's background color and TradingView's light/dark reading of it. Both come from the
 * chart's private widget (_chartWidget), not the API: each is null if TradingView changed it, and the
 * theme falls back on the site's (isDarkTheme).
 */
export function chartBackground(api: TvApi | null): { background: string | null; basedTheme: string | null } {
  let widget: TvChartWidget | undefined
  try {
    widget = api?.activeChart()._chartWidget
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
