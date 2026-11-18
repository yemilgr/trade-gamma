// The Bracket dialog's model (spec 45, ADR 0015): where each leg's slider
// goes, the price and percent it shows, what it would win or lose, and the
// last distances kept for the next one. Pure: the dialog only draws it.

import { prefs } from './prefs.ts'
import type { BracketPreview } from './types.ts'

export type LegKind = 'stop' | 'take_profit'

// What a leg's numbers are measured against, from the backend's preview and the row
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
}

// The distances from the average price a leg starts at, in percent: of loss for the stop, of gain for the take profit
export type Distances = Record<LegKind, number>
export type Remembered = { share: Distances; option: Distances }

const KEY = 'bracket'

export const DEFAULTS: Remembered = {
  share: { stop: 5, take_profit: 10 },
  option: { stop: 30, take_profit: 50 },
}

// The farthest a slider goes from the average price, in percent
const REACH: Record<'share' | 'option', Distances> = {
  share: { stop: 25, take_profit: 100 },
  option: { stop: 95, take_profit: 300 },
}

/** The context of a holding from its row and the preview. */
export function contextOf(
  row: { qty: number; sec_type: string },
  preview: Pick<BracketPreview, 'average' | 'last' | 'tick' | 'option'>,
): Context {
  return {
    long: row.qty > 0,
    size: Math.abs(Math.round(row.qty)),
    multiplier: row.sec_type === 'OPT' ? 100 : 1,
    average: preview.average,
    last: preview.last,
    tick: preview.tick,
    option: preview.option,
  }
}

/** The price on the tick (floats: 2.3 / 0.01 is 229.99999999999997). */
export function snap(price: number, tick: number): number {
  return Math.round(Math.round(price / tick + 1e-9) * tick * 1e6) / 1e6
}

/** Whether the leg is below the market: a stop of a long, a take profit of a short. */
function below(kind: LegKind, ctx: Context): boolean {
  return ctx.long === (kind === 'stop')
}

/**
 * The prices a leg's slider spans: on its side of the market, a tick away at
 * the near end (what the backend accepts, ADR 0010) and the reach from the
 * average price at the far end.
 */
export function legRange(kind: LegKind, ctx: Context): { min: number; max: number } {
  const reach = REACH[ctx.option ? 'option' : 'share'][kind] / 100
  const away = (kind === 'stop' ? 1 : -1) * (ctx.long ? -1 : 1) // loss side: down for a long
  const far = ctx.average * (1 + away * reach)
  if (below(kind, ctx)) {
    const near = snap(ctx.last - ctx.tick, ctx.tick)
    return { min: Math.min(near, Math.max(ctx.tick, snap(far, ctx.tick))), max: near }
  }
  const near = snap(ctx.last + ctx.tick, ctx.tick)
  return { min: near, max: Math.max(near, snap(far, ctx.tick)) }
}

/** The price a slider position (0 to 1) stands for. */
export function priceAt(fraction: number, range: { min: number; max: number }, tick: number): number {
  const at = Math.min(1, Math.max(0, fraction))
  return snap(range.min + (range.max - range.min) * at, tick)
}

/** The slider position (0 to 1) of a price, held inside the range. */
export function fractionOf(price: number, range: { min: number; max: number }): number {
  if (range.max <= range.min) return 0
  return Math.min(1, Math.max(0, (price - range.min) / (range.max - range.min)))
}

/** The price's distance from the average price, in percent, signed as the price moved. */
export function percentOf(price: number, average: number): number {
  return average > 0 ? ((price - average) / average) * 100 : 0
}

/** The price at a percent from the average price. */
export function priceFromPercent(percent: number, average: number, tick: number): number {
  return snap(average * (1 + percent / 100), tick)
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

/** The price a leg starts at, from a distance in percent from the average price (a loss for the stop, a gain for the take profit), held in its range. */
export function startPrice(kind: LegKind, distance: number, ctx: Context): number {
  const range = legRange(kind, ctx)
  const away = (kind === 'stop' ? -1 : 1) * (ctx.long ? 1 : -1)
  const price = priceFromPercent(away * Math.abs(distance), ctx.average, ctx.tick)
  return Math.min(range.max, Math.max(range.min, price))
}

/** The distances kept, dropping what isn't a positive number (it may be from another version). */
export function readRemembered(kept: unknown): Remembered {
  const read = (value: unknown, fallback: Distances): Distances => {
    const raw = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
    const number = (x: unknown, or: number) => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : or)
    return { stop: number(raw.stop, fallback.stop), take_profit: number(raw.take_profit, fallback.take_profit) }
  }
  const raw = typeof kept === 'object' && kept !== null ? (kept as Record<string, unknown>) : {}
  return { share: read(raw.share, DEFAULTS.share), option: read(raw.option, DEFAULTS.option) }
}

export function loadRemembered(): Remembered {
  return readRemembered(prefs.get(KEY))
}

/** Keeps the legs' distances as the ones the next Bracket starts with, for shares or options. */
export function rememberDistances(option: boolean, distances: Partial<Distances>) {
  const all = loadRemembered()
  const key = option ? 'option' : 'share'
  prefs.set(KEY, { ...all, [key]: { ...all[key], ...distances } })
}

/** The distance from the average price in percent of a leg at a price (a loss for the stop, a gain for the take profit), what the next Bracket starts with. */
export function distanceOf(kind: LegKind, price: number, ctx: Context): number {
  const percent = percentOf(price, ctx.average)
  const gain = ctx.long ? percent : -percent
  return Math.round((kind === 'stop' ? -gain : gain) * 10) / 10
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

/** The dialog's title. */
export function bracketQuestion(name: string, size: number, edit: boolean): string {
  return `${edit ? 'Edit' : 'Create'} Bracket: ${size} ${name}`
}

/** The request the dialog sends: only the legs that are on. */
export function bracketRequest(
  stop: number | null,
  takeProfit: number | null,
  quantity: number,
): { stop: number | null; take_profit: number | null; quantity: number } {
  return { stop, take_profit: takeProfit, quantity }
}

/** What the backend's preview says the holding already has, for the dialog's notes. */
export function bracketNotes(preview: BracketPreview): string[] {
  const notes: string[] = []
  if (preview.trailing) notes.push('Its trailing stop is replaced by the stop')
  if (preview.stop !== null || preview.take_profit !== null)
    notes.push('The stop and take profit it has are moved')
  return notes
}
