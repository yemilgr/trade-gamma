// What the extension draws on one chart of the layout: its pill, bars and level lines, of that
// chart's ticker and on the intervals the settings show

import { barRects, placementKey } from './bars'
import { isVisibleOn } from './intervals'
import { levelsOf } from './levels'
import { Lines } from './lines'
import { Overlay } from './overlay'
import { Pill } from './pill'
import type { Profile } from './protocol'
import type { Settings } from './settings'
import { statusOf } from './status'
import { type TickerOf, tickerOf } from './symbol'
import { type Theme, themeOf } from './theme'
import type { TickerData } from './tickers'
import { type ChartRef, chartBackground, chartPane, chartResolution, chartScale, chartSymbol, isDarkTheme } from './tv'

/** What a layer takes from the page's script */
export interface Shared {
  settings(): Settings
  data(ticker: string): TickerData | undefined
  load(ticker: string): void
  switchMetric(): void
}

export class Layer {
  private readonly overlay = new Overlay()
  private readonly lines = new Lines()
  private readonly pill: Pill
  private readonly shared: Shared
  private ref: ChartRef
  private symbolTicker?: TickerOf
  /** The interval at the last frame */
  private resolution: string | null = null

  constructor(ref: ChartRef, shared: Shared) {
    this.ref = ref
    this.shared = shared
    this.pill = new Pill(
      () => {
        const ticker = this.ticker
        if (ticker) shared.load(ticker)
      },
      () => shared.switchMetric(),
    )
    this.update(ref)
  }

  /** The chart as it is now, and its symbol */
  update(ref: ChartRef) {
    this.ref = ref
    const symbol = chartSymbol(ref.chart)
    this.symbolTicker = symbol === null ? undefined : tickerOf(symbol)
  }

  /** The chart's ticker, if it's one the backend can have */
  get ticker(): string | null {
    return this.symbolTicker && 'ticker' in this.symbolTicker ? this.symbolTicker.ticker : null
  }

  /** The pill and the level lines, as things are now */
  render() {
    const settings = this.shared.settings()
    const shown = this.isShown(chartResolution(this.ref.chart))
    const profile = shown ? this.profile() : null
    const theme = this.theme()
    const pane = chartPane(this.ref)
    // Without a pane only the active chart's pill shows, over the page, so they don't pile up there
    if (shown && (pane || this.ref.active)) {
      const data = this.ticker ? this.shared.data(this.ticker) : undefined
      const view = {
        api: true,
        ticker: this.symbolTicker,
        state: data?.state,
        loading: data?.loading,
        loadError: data?.loadError,
        metric: settings.metric,
      }
      this.pill.show(statusOf(view), pane, profile ? settings : null, theme)
    } else {
      this.pill.remove()
    }
    this.lines.show(this.ref.chart, profile ? levelsOf(profile, settings.metric, theme, settings) : [], theme)
  }

  /** Each frame: the bars follow the price scale as the chart scrolls, zooms or rescales, and a new
   * interval shows or hides everything at once */
  paint() {
    const now = chartResolution(this.ref.chart)
    if (now !== this.resolution) {
      this.resolution = now
      this.render()
    }
    const { bars, metric, composite } = this.shared.settings()
    const profile = bars && this.isShown(now) ? this.profile() : null
    const pane = profile ? chartPane(this.ref) : null
    const scale = pane ? chartScale(this.ref.chart) : null
    // A chart hidden behind a maximized one has no size
    if (!profile || !pane || !scale || !pane.clientWidth || !pane.clientHeight) {
      this.overlay.clear()
      return
    }
    const { clientWidth: width, clientHeight: height } = pane
    // Where the strikes are now, read each frame: a frame whose heights caught up with TradingView's
    // range draws the bars again, so they stay on the level lines
    const placement = placementKey(profile, metric, scale.y, width, height)
    if (placement === null) {
      this.overlay.clear()
      return
    }
    const theme = this.theme()
    const key = `${profile.symbol}:${profile.ts}:${metric}:${composite}:${theme}:${placement}`
    this.overlay.draw(pane, () => barRects(profile, metric, scale.y, width, height, theme, composite), key, theme)
  }

  remove() {
    this.pill.remove()
    this.overlay.remove()
    this.lines.show(this.ref.chart, [], this.theme())
  }

  private isShown(resolution: string | null): boolean {
    return isVisibleOn(resolution, this.shared.settings().intervals)
  }

  /** The look the chart gets: the setting's, or its background's */
  private theme(): Theme {
    return themeOf(this.shared.settings().theme, { ...chartBackground(this.ref.chart), siteDark: isDarkTheme() })
  }

  /** The profile the pill sums up, which the bars draw: also a ticker's latest recording if it isn't loaded */
  private profile(): Profile | null {
    const ticker = this.ticker
    const state = ticker ? this.shared.data(ticker)?.state : undefined
    const profile = state?.kind === 'ready' || state?.kind === 'not-loaded' ? state.profile : null
    return profile && profile.symbol === ticker ? profile : null
  }
}
