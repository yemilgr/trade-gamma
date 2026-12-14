// The page's script, in TradingView's own world (it reads window.TradingViewApi): follows the
// layout's charts (or the active one, as the settings say) and their tickers, asks the extension what
// TradeGamma's backend has of their GEX, and shows it on each as the settings say (the popup's, or a
// pill's VOL/OI chip), on the chart intervals they show it on.

import { Layer, type Shared } from './layer'
import { Pill } from './pill'
import { type ExtensionMessage, type GexState, type PageMessage, type Request, SOURCE } from './protocol'
import { DEFAULT_SETTINGS, otherMetric, type Settings } from './settings'
import { statusOf } from './status'
import { themeOf } from './theme'
import { Tickers } from './tickers'
import { chartApi, charts, isDarkTheme, type TvApi } from './tv'

/** How often the layout's charts and their symbols are read, and the pills put back on their panes */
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
let api: TvApi | null = null
/** What is drawn on each chart, by its id */
const layers = new Map<string, Layer>()
const tickers = new Tickers(ask, render)
const shared: Shared = {
  settings: () => settings,
  data: (ticker) => tickers.get(ticker),
  load: (ticker) => void tickers.load(ticker),
  // Saved, it comes back as a change, to this tab as to every other
  switchMetric: () =>
    post({ source: SOURCE, to: 'extension', kind: 'save-settings', settings: { ...settings, metric: otherMetric(settings.metric) } }),
}

function applySettings(next: Settings) {
  settings = next
  watch()
}

/** Every chart as things are now: run on each answer, and each second and on each change of the
 * settings through watch, so a chart's new background shows within a second */
function render() {
  for (const layer of layers.values()) layer.render()
}

/** A layer for each chart to draw on, and the tickers on them */
function watch() {
  if (!api) return
  const refs = charts(api, settings.charts === 'all')
  const ids = new Set(refs.map((ref) => ref.id))
  for (const [id, layer] of layers) {
    if (ids.has(id)) continue
    layer.remove()
    layers.delete(id)
  }
  for (const ref of refs) {
    const layer = layers.get(ref.id)
    if (layer) layer.update(ref)
    else layers.set(ref.id, new Layer(ref, shared))
  }
  tickers.keep([...layers.values()].flatMap((layer) => layer.ticker ?? []))
  render()
}

function paint() {
  requestAnimationFrame(paint)
  for (const layer of layers.values()) layer.paint()
}

/** Over the page, as there's no chart to put it on */
function showNoApi() {
  const theme = themeOf(settings.theme, { background: null, basedTheme: null, siteDark: isDarkTheme() })
  const nothing = () => {}
  new Pill(nothing, nothing).show(statusOf({ api: false, metric: settings.metric }), null, null, theme)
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
    showNoApi()
    return
  }
  api = found
  watch()
  setInterval(watch, WATCH_MS)
  requestAnimationFrame(paint)
  setInterval(() => {
    // A hidden tab needn't keep the backend busy
    if (document.visibilityState === 'visible') tickers.refreshAll()
  }, REFRESH_MS)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') tickers.refreshAll()
  })
}

void start()
