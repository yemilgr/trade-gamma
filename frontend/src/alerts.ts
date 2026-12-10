// The alerts (spec 56, ADR 0023): what the page watches of the tickers its
// charts show live, and what it says of them. Pure but for loadAlertPrefs and
// saveAlertPrefs.

import type { Drawing } from './drawings.ts'
import type { Interval } from './interval.ts'
import { sessionAt, type Hours } from './marketStatus.ts'
import { prefs } from './prefs.ts'
import { clockET } from './time.ts'
import type { ConnectionStatus } from './ws.ts'

// The Alerts menu's switches, one for each kind of alert, in its order. All off at first
export const ALERT_SWITCHES = [{ id: 'lines', name: 'Horizontal lines' }] as const

export type AlertSwitch = (typeof ALERT_SWITCHES)[number]['id']

export type AlertSwitches = Record<AlertSwitch, boolean>

// What is kept: the switches, and whether an alert sounds (on at first)
export type AlertPrefs = AlertSwitches & { sound: boolean }

const KEY = 'alerts'

/** What a kept value holds: a switch it keeps no valid value for is off, the sound on. */
export function alertPrefsOf(value: unknown): AlertPrefs {
  const kept = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
  const on = Object.fromEntries(ALERT_SWITCHES.map(({ id }) => [id, kept[id] === true])) as AlertSwitches
  return { ...on, sound: kept.sound !== false }
}

export function loadAlertPrefs(): AlertPrefs {
  return alertPrefsOf(prefs.get(KEY))
}

/** Keeps them. */
export function saveAlertPrefs(alertPrefs: AlertPrefs) {
  prefs.set(KEY, { version: 1, ...alertPrefs })
}

// What a chart reports of what it shows, as far as the alerts care
export type ShownChart = {
  // The ticker shown: none on an empty chart, a contract's or one loading
  shownSymbol: string | null
  loaded: { interval: Interval; session: string | null } | null
  session: string
  latestSession: string
  profileLabel: string
}

export type WatchedChart = { index: number; symbol: string; interval: Interval }

/** The charts that show a ticker live (not a past session or profile), by their place in the layout. */
export function watchedCharts(charts: readonly (ShownChart | undefined)[]): WatchedChart[] {
  return charts.flatMap((chart, index) => {
    if (!chart?.shownSymbol || !chart.loaded) return []
    const live = chart.loaded.session === null && chart.session === chart.latestSession && chart.profileLabel === ''
    return live ? [{ index, symbol: chart.shownSymbol, interval: chart.loaded.interval }] : []
  })
}

/** Whether prices at now (ms) can alert: IB connected, so its data is live, and the regular session. */
export function alerting(status: ConnectionStatus | null, now: number, hours: Hours | null): boolean {
  return status === 'active' && sessionAt(new Date(now), hours) === 'open'
}

/** A price level of a ticker: its key tells it apart from the others, its name is what the popup calls it. */
export type AlertLevel = { key: string; name: string; price: number }

/** The levels of a ticker the price passed at once. */
export type CrossingAlert = { symbol: string; direction: 'above' | 'below'; levels: AlertLevel[] }

// What a ticker has that its levels come from
export type LevelSources = {
  // Its drawings; undefined until they load
  drawings: readonly Drawing[] | undefined
}

/** A ticker's levels of the switches that are on. */
export function alertLevels(on: AlertSwitches, { drawings }: LevelSources): AlertLevel[] {
  const lines = on.lines ? (drawings ?? []) : []
  return lines.flatMap((drawing) =>
    drawing.kind === 'hline' ? [{ key: `hline:${drawing.id}`, name: 'line', price: drawing.price }] : [],
  )
}

const priceText = (price: number) => price.toFixed(price < 1 ? 4 : 2)

/** What the popup says of a crossing at now (ms). */
export function crossingText({ symbol, direction, levels }: CrossingAlert, now: number): string {
  const passed = levels.map((level) => `${level.name} ${priceText(level.price)}`).join(', ')
  return `${symbol} crossed ${direction} ${passed} · ${clockET(now / 1000)}`
}

// A level that alerted does so again once the price has been this far from it
// (a fraction of the level) and this long has passed
export const REARM_DISTANCE = 0.0005
export const REARM_MS = 60_000
// With no price for this long, what was passed meanwhile isn't a crossing
export const STALE_MS = 60_000

type Side = 1 | -1

const sideOf = (price: number, level: number): Side | null =>
  price > level ? 1 : price < level ? -1 : null

// What is remembered of a level: where it was, the side of the last price off
// it (null with none yet), and, if it alerted, when and whether the price has
// been away from it since
type Watched = { at: number; side: Side | null; alerted: { when: number; away: boolean } | null }

type Ticker = { price: number; when: number; levels: Map<string, Watched> }

/** Which levels the price of each ticker passes, remembering the side it was on. */
export class Crossings {
  private tickers = new Map<string, Ticker>()

  /** A ticker's price at now (ms), with the levels it has now: the alert of those it passed, if any. */
  price(symbol: string, price: number, levels: readonly AlertLevel[], now: number): CrossingAlert | null {
    const heard = this.tickers.get(symbol)
    const before = heard && now - heard.when <= STALE_MS ? heard : null
    const after = new Map<string, Watched>()
    const crossed: AlertLevel[] = []
    let direction: Side = 1
    for (const level of levels) {
      const was = before?.levels.get(level.key)
      // A level that moved is on the side of the last price, whatever it was before
      const from = !was ? null : was.at === level.price ? was.side : sideOf(before!.price, level.price)
      const side = sideOf(price, level.price)
      let alerted = was?.alerted ?? null
      if (from !== null && side !== null && side !== from) {
        if (!alerted || (alerted.away && now - alerted.when >= REARM_MS)) {
          crossed.push(level)
          direction = side
          alerted = { when: now, away: false }
        }
      }
      if (alerted && Math.abs(price - level.price) >= level.price * REARM_DISTANCE - 1e-9) {
        alerted = { ...alerted, away: true }
      }
      after.set(level.key, { at: level.price, side: side ?? from, alerted })
    }
    this.tickers.set(symbol, { price, when: now, levels: after })
    if (crossed.length === 0) return null
    crossed.sort((a, b) => (a.price - b.price) * direction)
    return { symbol, direction: direction === 1 ? 'above' : 'below', levels: crossed }
  }

  /** Forget the tickers not among symbols. */
  keep(symbols: readonly string[]) {
    for (const symbol of this.tickers.keys()) {
      if (!symbols.includes(symbol)) this.tickers.delete(symbol)
    }
  }

  /** Forget everything: the next price of each level takes its side. */
  reset() {
    this.tickers.clear()
  }
}
