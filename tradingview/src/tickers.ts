// What the backend has of each ticker on the charts: asked once per ticker, however many charts show it

import type { GexState, Request } from './protocol'

export interface TickerData {
  /** The backend's latest answer; undefined while asking */
  state?: GexState
  /** Loading it was asked and is under way */
  loading: boolean
  /** Why loading it failed, until no chart shows the ticker */
  loadError?: string
}

export class Tickers {
  private readonly data = new Map<string, TickerData>()
  private readonly ask: (request: Request) => Promise<GexState>
  private readonly changed: () => void

  constructor(ask: (request: Request) => Promise<GexState>, changed: () => void) {
    this.ask = ask
    this.changed = changed
  }

  get(ticker: string): TickerData | undefined {
    return this.data.get(ticker)
  }

  /** Keep these tickers and forget the rest, asking about each new one */
  keep(tickers: Iterable<string>) {
    const wanted = new Set(tickers)
    for (const ticker of this.data.keys()) {
      if (!wanted.has(ticker)) this.data.delete(ticker)
    }
    for (const ticker of wanted) {
      if (this.data.has(ticker)) continue
      this.data.set(ticker, { loading: false })
      void this.refresh(ticker)
    }
  }

  refreshAll() {
    for (const ticker of this.data.keys()) void this.refresh(ticker)
  }

  /** Ask what there is of a kept ticker; an answer for one since forgotten is dropped */
  async refresh(ticker: string) {
    const entry = this.data.get(ticker)
    if (!entry) return
    const state = await this.ask({ type: 'state', ticker })
    if (this.data.get(ticker) !== entry) return
    entry.state = state
    this.changed()
  }

  async load(ticker: string) {
    const entry = this.data.get(ticker)
    if (!entry || entry.loading) return
    entry.loading = true
    this.changed()
    const state = await this.ask({ type: 'load', ticker })
    if (this.data.get(ticker) !== entry) return
    entry.loading = false
    if (state.kind === 'error') entry.loadError = state.message
    else {
      entry.state = state
      entry.loadError = undefined
    }
    this.changed()
  }
}
