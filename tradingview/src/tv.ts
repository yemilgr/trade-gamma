// Everything the extension uses of TradingView's page, in one place: window.TradingViewApi is
// internal and undocumented (spec 59), so a TradingView update that changes it should only need
// changes here.

interface TvPriceScale {
  getVisiblePriceRange(): { from: number; to: number } | null
  getMode(): number
  priceToCoordinate(price: number): number | null
}

interface TvPane {
  hasMainSeries(): boolean
  getMainSourcePriceScale(): TvPriceScale | null
}

interface TvChart {
  symbol(): string
  getPanes(): TvPane[]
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
  /** Changes whenever the prices' heights do: the range shown, linear or log, the pane's size */
  key: string
  y(price: number): number | null
}

export function activeScale(api: TvApi, pane: HTMLElement): Scale | null {
  const scale = mainPane(api)?.pane.getMainSourcePriceScale()
  if (!scale) return null
  try {
    const range = scale.getVisiblePriceRange()
    if (!range) return null
    return {
      key: `${range.from}:${range.to}:${scale.getMode()}:${pane.clientWidth}x${pane.clientHeight}`,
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
