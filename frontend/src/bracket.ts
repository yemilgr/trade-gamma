// A Bracket's legs on a holding (spec 45, ADR 0015): what a leg at a price is
// from the average price, what it would win or lose, where it may be, and the
// last distances kept for the next one. Pure: pendingBracket.ts builds on it.

import { priceDecimals } from './futures.ts'
import { prefs } from './prefs.ts'

export type LegKind = 'stop' | 'take_profit'

// What a leg's numbers are measured against
export type Context = {
  // The holding is long (else short)
  long: boolean
  // Whole shares or contracts held
  size: number
  // Dollars per point of price: 100 for an option, else 1
  multiplier: number
  average: number
  last: number
  tick: number
  option: boolean
  // A future's, whose distances are kept apart
  future?: boolean
}

// The distances from the average price a leg starts at, in percent: of loss for the stop, of gain for the take profit
export type Distances = Record<LegKind, number>
// `underlying`: those of an Open of options on its underlying's chart (spec 79), from the underlying's price
export type Remembered = { share: Distances; option: Distances; future: Distances; underlying: Distances }

const KEY = 'bracket'

export const DEFAULTS: Remembered = {
  share: { stop: 5, take_profit: 10 },
  option: { stop: 30, take_profit: 50 },
  // A share's would be 1,250 points of NQ
  future: { stop: 0.15, take_profit: 0.3 },
  underlying: { stop: 0.5, take_profit: 1 },
}

/** The price on the tick (floats: 2.3 / 0.01 is 229.99999999999997). */
export function snap(price: number, tick: number): number {
  return Math.round(Math.round(price / tick + 1e-9) * tick * 1e6) / 1e6
}

/** Whether the leg is below the market: a stop of a long, a take profit of a short. */
function below(kind: LegKind, ctx: Context): boolean {
  return ctx.long === (kind === 'stop')
}

/** The price's distance from the average price, in percent, signed as the price moved. */
export function percentOf(price: number, average: number): number {
  return average > 0 ? ((price - average) / average) * 100 : 0
}

/** What the holding wins (positive) or loses (negative) if the leg fills at the price. */
export function legResult(price: number, ctx: Context): number {
  return (ctx.long ? 1 : -1) * (price - ctx.average) * ctx.size * ctx.multiplier
}

/** Why a price can't be the leg (the backend's rule, ADR 0010), null if it can. */
export function legRefusal(kind: LegKind, price: number, ctx: Context): string | null {
  if (!Number.isFinite(price) || price <= 0) return 'Enter a price'
  const gap = Math.round(((price - ctx.last) / ctx.tick) * 1e6) / 1e6
  const name = kind === 'stop' ? 'stop' : 'take profit'
  if (below(kind, ctx) && gap > -1) return `A ${name} must be below the market`
  if (!below(kind, ctx) && gap < 1) return `A ${name} must be above the market`
  return null
}

/** The distances kept, dropping what isn't a positive number (it may be from another version). */
export function readRemembered(kept: unknown): Remembered {
  const read = (value: unknown, fallback: Distances): Distances => {
    const raw = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
    const number = (x: unknown, or: number) => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : or)
    return { stop: number(raw.stop, fallback.stop), take_profit: number(raw.take_profit, fallback.take_profit) }
  }
  const raw = typeof kept === 'object' && kept !== null ? (kept as Record<string, unknown>) : {}
  return {
    share: read(raw.share, DEFAULTS.share),
    option: read(raw.option, DEFAULTS.option),
    future: read(raw.future, DEFAULTS.future),
    underlying: read(raw.underlying, DEFAULTS.underlying),
  }
}

export function loadRemembered(): Remembered {
  return readRemembered(prefs.get(KEY))
}

/** Which distances a Bracket starts with: a future's, an option's or shares'. */
export function distancesKey(option: boolean, future: boolean): keyof Remembered {
  return future ? 'future' : option ? 'option' : 'share'
}

/** Keeps the legs' distances as the ones the next Bracket starts with, for shares, options or futures. */
export function rememberDistances(option: boolean, distances: Partial<Distances>, future = false) {
  keep(distancesKey(option, future), distances)
}

/** The same for an Open of options sent from its underlying's chart (spec 79). */
export function rememberUnderlying(distances: Partial<Distances>) {
  keep('underlying', distances)
}

function keep(key: keyof Remembered, distances: Partial<Distances>) {
  const all = loadRemembered()
  prefs.set(KEY, { ...all, [key]: { ...all[key], ...distances } })
}

/** The distance from the average price in percent of a leg at a price (a loss for the stop, a gain for the take profit), what the next Bracket starts with. */
export function distanceOf(kind: LegKind, price: number, ctx: Context): number {
  const percent = percentOf(price, ctx.average)
  const gain = ctx.long ? percent : -percent
  const places = ctx.future ? 100 : 10
  return Math.round((kind === 'stop' ? -gain : gain) * places) / places
}

/** A signed percent: +12.0% / -5.0%. */
export function formatPercent(percent: number): string {
  const sign = percent > 0 ? '+' : percent < 0 ? '−' : ''
  return `${sign}${Math.abs(percent).toFixed(1)}%`
}

/** A signed amount of dollars: +$120 / −$45. */
export function formatResult(amount: number): string {
  const sign = amount > 0 ? '+' : amount < 0 ? '−' : ''
  return `${sign}$${Math.abs(amount).toLocaleString('en-US', { maximumFractionDigits: 0 })}`
}

/**
 * A future's price with what it is from the entry: `24,960.00 · −40.00 pts · −$80`, the price and the points with
 * the decimals of its tick; no dollars while `result` is null.
 */
export function pointsLabel(price: number, average: number, long: boolean, tick: number, result: number | null): string {
  const places = priceDecimals(tick)
  const written = (value: number) =>
    value.toLocaleString('en-US', { minimumFractionDigits: places, maximumFractionDigits: places })
  const gain = (long ? 1 : -1) * (price - average)
  const sign = gain > 0 ? '+' : gain < 0 ? '−' : ''
  const parts = [written(price), `${sign}${written(Math.abs(gain))} pts`]
  if (result !== null) parts.push(formatResult(result))
  return parts.join(' · ')
}
