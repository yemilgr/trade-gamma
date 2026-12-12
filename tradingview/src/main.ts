// The page's script, in TradingView's own world (it reads window.TradingViewApi): follows the active
// chart's ticker, asks the extension what TradeGamma's backend has of its GEX, and shows it.

import { barRects } from './bars'
import { levelsOf } from './levels'
import { Lines } from './lines'
import { Overlay } from './overlay'
import { Pill } from './pill'
import { type ExtensionMessage, type GexState, type PageMessage, type Profile, type Request, SOURCE } from './protocol'
import { statusOf, type View } from './status'
import { tickerOf } from './symbol'
import { activePane, activeScale, activeSymbol, chartApi, isDarkTheme, type TvApi } from './tv'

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
  waiting.get(message.id)?.(message.state)
  waiting.delete(message.id)
})

function ask(request: Request): Promise<GexState> {
  const id = nextId++
  const message: PageMessage = { source: SOURCE, to: 'extension', id, request }
  return new Promise((resolve) => {
    waiting.set(id, resolve)
    window.postMessage(message, window.location.origin)
  })
}

const view: View = { api: false, metric: 'VOL' }
let symbol: string | null = null
let api: TvApi | null = null
const pill = new Pill(() => void load())
const overlay = new Overlay()
const lines = new Lines()

/** The pill and the level lines, as the view is now: run on each answer and each second */
function render() {
  pill.show(statusOf(view), activePane(api))
  if (api) {
    const profile = shownProfile()
    const dark = isDarkTheme()
    lines.show(api, profile ? levelsOf(profile, view.metric, dark) : [], dark)
  }
}

/** The profile the pill sums up, which the bars draw: also a ticker's latest recording if it isn't loaded */
function shownProfile(): Profile | null {
  const state = view.state
  const profile = state?.kind === 'ready' || state?.kind === 'not-loaded' ? state.profile : null
  return profile && profile.symbol === currentTicker() ? profile : null
}

/** Each frame: the bars follow the price scale as the chart scrolls, zooms or rescales */
function paint() {
  requestAnimationFrame(paint)
  const profile = shownProfile()
  const pane = api ? activePane(api) : null
  const scale = api && pane && profile ? activeScale(api, pane) : null
  if (!profile || !pane || !scale) {
    overlay.clear()
    return
  }
  const key = `${profile.symbol}:${profile.ts}:${view.metric}:${scale.key}`
  overlay.draw(pane, () => barRects(profile, view.metric, scale.y, pane.clientWidth, pane.clientHeight), key)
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
