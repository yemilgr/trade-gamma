// Everything the extension uses of TradingView's page, in one place: window.TradingViewApi is
// internal and undocumented (spec 59), so a TradingView update that changes it should only need
// changes here.

interface TvChart {
  symbol(): string
}

interface TvApi {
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

/** The element over the active chart's main pane, where the extension draws */
export function activePane(): HTMLElement | null {
  return (
    document.querySelector<HTMLElement>('.chart-container.active .chart-gui-wrapper') ??
    document.querySelector<HTMLElement>('.chart-gui-wrapper')
  )
}
