// The page's script, in TradingView's own world (it reads window.TradingViewApi): follows the active
// chart's ticker, asks the extension what TradeGamma's backend has of its GEX, and shows it as the
// settings say (the popup's, or the pill's VOL/OI chip), on the chart intervals they show it on.

import { barRects, placementKey } from './bars'
import { isVisibleOn } from './intervals'
import { levelsOf } from './levels'
import { Lines } from './lines'
import { Overlay } from './overlay'
import { Pill } from './pill'
import { type ExtensionMessage, type GexState, type PageMessage, type Profile, type Request, SOURCE } from './protocol'
import { DEFAULT_SETTINGS, otherMetric, type Settings } from './settings'
import { statusOf, type View } from './status'
import { type Theme, themeOf } from './theme'
import { tickerOf } from './symbol'
import { activePane, activeResolution, activeScale, activeSymbol, chartApi, chartBackground, isDarkTheme, type TvApi } from './tv'

/** How often the active chart's symbol is read, and the pill put back on its pane */
const WATCH_MS = 1_000
/** How often the backend is asked again: its cycle records a new snapshot every period */
const REFRESH_MS = 10_000
/** How long TradingView has to put its chart API on the page */
const API_WAIT_MS = 60_000

let nextId = 1
const waiting = new Map<number, (state: GexState) => void>()

window.addEventListener('message', (event) => {
  const message = event.data as ExtensionMessage | null
  if (event.source !== window || message?.source !== SOURCE || message.to !== 'page') return
  if (message.kind === 'settings') {
    applySettings(message.settings)
    return
  }
  waiting.get(message.id)?.(message.state)
  waiting.delete(message.id)
})

function post(message: PageMessage) {
  window.postMessage(message, window.location.origin)
}

function ask(request: Request): Promise<GexState> {
  const id = nextId++
  return new Promise((resolve) => {
    waiting.set(id, resolve)
    post({ source: SOURCE, to: 'extension', kind: 'request', id, request })
  })
}

let settings: Settings = DEFAULT_SETTINGS
const view: View = { api: false, metric: settings.metric }
let symbol: string | null = null
let api: TvApi | null = null
const pill = new Pill(
  () => void load(),
  // Saved, it comes back as a change, to this tab as to every other
  () => post({ source: SOURCE, to: 'extension', kind: 'save-settings', settings: { ...settings, metric: otherMetric(settings.metric) } }),
)
const overlay = new Overlay()
const lines = new Lines()

function applySettings(next: Settings) {
  settings = next
  view.metric = next.metric
  render()
}

/** The look the active chart gets: the setting's, or its background's */
function currentTheme(): Theme {
  return themeOf(settings.theme, { ...chartBackground(api), siteDark: isDarkTheme() })
}

/** Whether the active chart's interval is one the settings show the extension on */
function isShown(resolution: string | null = api && activeResolution(api)): boolean {
  return isVisibleOn(resolution, settings.intervals)
}

/** The pill and the level lines, as the view is now: run on each answer, each second, and each change
 * of the settings or of the interval, so a chart's new background shows within a second */
function render() {
  const shown = isShown()
  const profile = shown ? shownProfile() : null
  const theme = currentTheme()
  if (shown) pill.show(statusOf(view), activePane(api), profile ? view.metric : null, theme)
  else pill.remove()
  if (api) lines.show(api, profile ? levelsOf(profile, view.metric, theme, settings) : [], theme)
}

/** The profile the pill sums up, which the bars draw: also a ticker's latest recording if it isn't loaded */
function shownProfile(): Profile | null {
  const state = view.state
  const profile = state?.kind === 'ready' || state?.kind === 'not-loaded' ? state.profile : null
  return profile && profile.symbol === currentTicker() ? profile : null
}

/** The interval of the last frame */
let resolution: string | null = null

/** Each frame: the bars follow the price scale as the chart scrolls, zooms or rescales, and a new
 * interval shows or hides everything at once */
function paint() {
  requestAnimationFrame(paint)
  const now = api && activeResolution(api)
  if (now !== resolution) {
    resolution = now
    render()
  }
  const profile = shownProfile()
  const pane = api ? activePane(api) : null
  const scale = api && pane && profile ? activeScale(api) : null
  if (!isShown(now) || !settings.bars || !profile || !pane || !scale) {
    overlay.clear()
    return
  }
  const { clientWidth: width, clientHeight: height } = pane
  // Where the strikes are now, read each frame: a frame whose heights caught up with TradingView's
  // range draws the bars again, so they stay on the level lines
  const placement = placementKey(profile, view.metric, scale.y, width, height)
  if (placement === null) {
    overlay.clear()
    return
  }
  const theme = currentTheme()
  const key = `${profile.symbol}:${profile.ts}:${view.metric}:${theme}:${placement}`
  overlay.draw(pane, () => barRects(profile, view.metric, scale.y, width, height, theme), key, theme)
}

/** The ticker the pill is about, if it's one the backend can have */
function currentTicker(): string | null {
  return view.ticker && 'ticker' in view.ticker ? view.ticker.ticker : null
}

/** Ask what there is of the ticker; an answer for a ticker since changed is dropped */
async function refresh() {
  const ticker = currentTicker()
  if (!ticker) return
  const state = await ask({ type: 'state', ticker })
  if (ticker !== currentTicker()) return
  view.state = state
  render()
}

async function load() {
  const ticker = currentTicker()
  if (!ticker || view.loading) return
  view.loading = true
  render()
  const state = await ask({ type: 'load', ticker })
  if (ticker !== currentTicker()) return
  view.loading = false
  if (state.kind === 'error') view.loadError = state.message
  else view.state = state
  render()
}

function watch(found: TvApi) {
  const now = activeSymbol(found)
  if (now !== symbol) {
    symbol = now
    view.ticker = now === null ? undefined : tickerOf(now)
    view.state = undefined
    view.loading = false
    view.loadError = undefined
    void refresh()
  }
  render()
}

async function start() {
  post({ source: SOURCE, to: 'extension', kind: 'get-settings' })
  const since = Date.now()
  let found = chartApi()
  while (!found && Date.now() - since < API_WAIT_MS) {
    await new Promise((resolve) => setTimeout(resolve, 500))
    found = chartApi()
  }
  if (!found) {
    render()
    return
  }
  api = found
  view.api = true
  watch(found)
  setInterval(() => watch(found), WATCH_MS)
  requestAnimationFrame(paint)
  setInterval(() => {
    // A hidden tab needn't keep the backend busy
    if (document.visibilityState === 'visible') void refresh()
  }, REFRESH_MS)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void refresh()
  })
}

void start()
