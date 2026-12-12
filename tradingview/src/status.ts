// The pill on the chart that tells what the extension has of its ticker, or why it has nothing

import type { GexState, Metric, Profile } from './protocol'
import type { TickerOf } from './symbol'
import { formatEt } from './time'

export type Tone = 'ok' | 'muted' | 'warn' | 'error'

export interface Status {
  text: string
  tone: Tone
  /** The pill offers to load the ticker's GEX */
  canLoad: boolean
}

/** What the page's script knows */
export interface View {
  /** TradingView's chart API was found on the page */
  api: boolean
  /** The active chart's ticker; undefined before the chart has a symbol */
  ticker?: TickerOf
  /** The backend's latest answer about that ticker; undefined while asking */
  state?: GexState
  /** Loading it was asked and is under way */
  loading?: boolean
  /** Why loading it failed, until the ticker changes */
  loadError?: string
  metric: Metric
  now?: Date
}

function strike(price: number): string {
  return Number.isInteger(price) ? String(price) : price.toFixed(2)
}

/** "SPY 705.29 · VOL +710 −700 · ZG 704.30 · 15:44:12 ET" */
function summary(profile: Profile, metric: Metric, now?: Date): string {
  const parts = [`${profile.symbol} ${profile.spot.toFixed(2)}`]
  const first = profile.metrics[metric].majors[0]
  if (first) {
    const majors = [
      first.positive === null ? null : `+${strike(first.positive)}`,
      first.negative === null ? null : `−${strike(first.negative)}`,
    ].filter(Boolean)
    if (majors.length) parts.push(`${metric} ${majors.join(' ')}`)
  }
  const zeroGamma = profile.metrics[metric].zero_gamma
  if (zeroGamma !== null) parts.push(`ZG ${zeroGamma.toFixed(2)}`)
  parts.push(formatEt(profile.ts, now))
  return `GEX · ${parts.join(' · ')}`
}

function ibNote(ib: string): string {
  return ib === 'connected' ? '' : ' · IB disconnected'
}

export function statusOf(view: View): Status {
  const none = (text: string, tone: Tone = 'muted'): Status => ({ text, tone, canLoad: false })
  if (!view.api) return none("GEX: TradingView's chart API wasn't found on this page", 'error')
  if (!view.ticker) return none('GEX: waiting for the chart')
  if ('none' in view.ticker) {
    return none(view.ticker.none === 'future' ? 'GEX: futures have no options profile' : 'GEX: no ticker on this chart')
  }
  const ticker = view.ticker.ticker
  if (view.loading) return none(`GEX · ${ticker} · loading…`)
  if (view.loadError) return none(`GEX · ${ticker}: ${view.loadError}`, 'error')
  const state = view.state
  if (!state) return none(`GEX · ${ticker} · asking TradeGamma…`)
  switch (state.kind) {
    case 'backend-down':
      return none("GEX: TradeGamma's backend isn't running", 'error')
    case 'error':
      return none(`GEX · ${ticker}: ${state.message}`, 'error')
    case 'waiting':
      return none(`GEX · ${ticker} · taking its first snapshot…${ibNote(state.ib)}`, state.ib === 'connected' ? 'muted' : 'warn')
    case 'not-loaded':
      return state.profile
        ? { text: `${summary(state.profile, view.metric, view.now)} · not loaded`, tone: 'warn', canLoad: true }
        : { text: `GEX · ${ticker} isn't loaded`, tone: 'warn', canLoad: true }
    case 'ready':
      return {
        text: summary(state.profile, view.metric, view.now) + ibNote(state.ib),
        tone: state.ib === 'connected' ? 'ok' : 'warn',
        canLoad: false,
      }
  }
}
