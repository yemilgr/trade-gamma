// The Managed Trail on the chart (spec 74, ADR 0034): what its panel keeps,
// what a click sends and the stepped path of the stop. The backend trails
// (trail_engine.py); its line is orderLines.ts's and the path's drawing
// chart/trailPathPrimitive.ts.

import type { Interval } from './interval.ts'
import type { Session } from './marketStatus.ts'
import { prefs } from './prefs.ts'
import type { Toast } from './toasts.ts'
import type { TrailMode, TrailNoticeMessage, TrailRow } from './types.ts'

/** Whether a trail trails at once or from a price on the profit side. */
export type TrailStart = 'now' | 'price'

/** Whether it moves with the live price or at each candle's close. */
export type TrailMove = 'live' | 'close'

/**
 * The panel: the mode, what is typed for each (empty, the click sets the
 * distance, or `FACTORY`'s), when it moves and when it starts.
 */
export type TrailSettings = { mode: TrailMode; values: Record<TrailMode, string>; move: TrailMove; start: TrailStart }

export const TRAIL_MODES: readonly TrailMode[] = ['$', '%', 'atr', 'candles']

export const MODE_NAMES: Record<TrailMode, string> = { $: '$', '%': '%', atr: 'ATR', candles: 'Candles' }

/** What a mode trails by with nothing typed (the backend's too); none for the click's. */
export const FACTORY: Partial<Record<TrailMode, string>> = { atr: '2', candles: '3' }

/** Candles move at the close only. */
export function moveOf(mode: TrailMode, move: TrailMove): TrailMove {
  return mode === 'candles' ? 'close' : move
}

/** Whether a trail so set works from closed candles, of its interval. */
export function usesCandles(mode: TrailMode, move: TrailMove): boolean {
  return mode === 'atr' || mode === 'candles' || move === 'close'
}

/** The interval a trail placed on a chart at `chart` has: the one chosen, else the chart's, 5m on a daily one. */
export function trailIntervalOf(chart: Interval, chosen: Interval | ''): Interval {
  return chosen || (chart === '1d' ? '5m' : chart)
}

const KEY = 'trail'

/** The settings kept, dropping what isn't theirs (it may be from another version). */
export function readTrailSettings(kept: unknown): TrailSettings {
  const raw = typeof kept === 'object' && kept !== null ? (kept as Record<string, unknown>) : {}
  const values = typeof raw.values === 'object' && raw.values !== null ? (raw.values as Record<string, unknown>) : {}
  const text = (value: unknown) => (typeof value === 'string' ? value : '')
  return {
    mode: TRAIL_MODES.find((mode) => mode === raw.mode) ?? '$',
    values: { $: text(values.$), '%': text(values['%']), atr: text(values.atr), candles: text(values.candles) },
    move: raw.move === 'close' ? 'close' : 'live',
    start: raw.start === 'price' ? 'price' : 'now',
  }
}

export function saveTrailSettings(settings: TrailSettings) {
  prefs.set(KEY, settings)
}

/** The value typed for the mode: null with none (the click's distance), NaN for one that can't trail. */
export function typedValue({ mode, values }: TrailSettings): number | null {
  return valueOf(mode, values[mode])
}

/** As `typedValue`, of one mode's text. */
export function valueOf(mode: TrailMode, typed: string): number | null {
  const text = typed.trim()
  if (text === '') return null
  const value = Number(text)
  if (mode === 'candles') return Number.isInteger(value) && value >= 1 ? value : NaN
  return value > 0 && !(mode === '%' && value >= 100) ? value : NaN
}

// What is chosen while a trail is armed and not kept
function armedValue<T>(initial: T) {
  let value = initial
  const listeners = new Set<() => void>()
  return {
    get: () => value,
    set(next: T) {
      value = next
      for (const listener of listeners) listener()
    },
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
  }
}

// The start price typed: of one ticker's click (the choice of starting at a price is kept)
export const typedStart = armedValue('')
// The interval chosen instead of the chart's; cleared as the panel closes
export const chosenInterval = armedValue<Interval | ''>('')

const priceOf = (text: string): number => {
  const price = Number(text.trim())
  return price > 0 ? price : NaN
}

export const START_PROBLEM = "The trail's start must be a price above zero"

/**
 * The price a trail placed with the stop at `stop` and the market at `last`
 * starts at; null: now, NaN: what is typed is no price. With nothing typed,
 * as far past the market as the stop is short of it.
 */
export function startPriceOf(settings: TrailSettings, typed: string, stop: number, last: number): number | null {
  if (settings.start === 'now') return null
  return typed.trim() === '' ? Math.round((2 * last - stop) * 100) / 100 : priceOf(typed)
}

/** Why a typed value can't trail, in the backend's words. */
export function valueProblem(mode: TrailMode): string {
  if (mode === 'candles') return "The trail's value must be a whole number of candles, 1 or more"
  return `The trail's value must be above zero${mode === '%' ? ' and under 100' : ''}`
}

/** What the backend is sent to place a trail. */
export type TrailRequest = {
  quantity: number
  // An option's `underlying`: its trail moves an Underlying stop
  source: TrailRow['source']
  price: number
  mode: TrailMode
  value: number | null
  interval: Interval
  move: TrailMove
  start_price: number | null
}

export function trailRequestOf(
  click: { price: number; quantity: number },
  settings: TrailSettings,
  source: TrailRow['source'],
  interval: Interval,
  // What is typed as the start price, and the market a start not typed mirrors the stop about
  start: { text: string; last: number } = { text: '', last: click.price },
): TrailRequest {
  return {
    quantity: click.quantity,
    source,
    price: click.price,
    mode: settings.mode,
    value: typedValue(settings),
    interval: trailIntervalOf(interval, ''),
    move: moveOf(settings.mode, settings.move),
    start_price: startPriceOf(settings, start.text, click.price, start.last),
  }
}

/** The panel of a trail being edited; `start` only counts while it waits. */
export type TrailForm = {
  mode: TrailMode
  value: string
  move: TrailMove
  interval: Interval
  start: TrailStart
  startText: string
}

export function editFormOf(trail: TrailRow): TrailForm {
  return {
    mode: trail.mode,
    value: String(trail.value),
    move: trail.move,
    interval: trail.interval,
    start: trail.start_price === null ? 'now' : 'price',
    startText: trail.start_price === null ? '' : String(trail.start_price),
  }
}

/** The form in another mode, with that mode's value: its own, else its factory's, else how far behind it is in $. */
export function switchMode(form: TrailForm, mode: TrailMode, trail: TrailRow): TrailForm {
  if (mode === form.mode) return form
  const value = mode === trail.mode ? trail.value : mode === '%' ? 1 : (FACTORY[mode] ?? trail.distance ?? '')
  return { ...form, mode, value: String(value) }
}

/** What the backend is sent to change a trail: only what changed. */
export type TrailEdit = {
  quantity: number
  mode?: TrailMode
  value?: number
  interval?: Interval
  move?: TrailMove
  stop?: number
  start_price?: number | null
}

/** What saving the form sends: null with nothing changed, or why it can't be sent. */
export function editOf(form: TrailForm, trail: TrailRow, quantity: number): TrailEdit | { problem: string } | null {
  const value = valueOf(form.mode, form.value)
  if (value === null || Number.isNaN(value)) return { problem: valueProblem(form.mode) }
  const edit: TrailEdit = { quantity }
  if (form.mode !== trail.mode || value !== trail.value) Object.assign(edit, { mode: form.mode, value })
  const move = moveOf(form.mode, form.move)
  if (move !== trail.move) edit.move = move
  if (usesCandles(form.mode, move) && form.interval !== trail.interval) edit.interval = form.interval
  // A trail that has started never waits again
  if (trail.start_price !== null) {
    const start = form.start === 'now' ? null : priceOf(form.startText)
    if (Number.isNaN(start)) return { problem: START_PROBLEM }
    if (start !== trail.start_price) edit.start_price = start
  }
  return Object.keys(edit).length === 1 ? null : edit
}

/** The trails a chart draws the path of: its contract's, else those of its ticker's price, its shares' and its options' underlying. */
export function trailsShown(trails: readonly TrailRow[], contract: { conId: number } | null, symbol: string): TrailRow[] {
  return trails.filter((trail) =>
    contract !== null
      ? trail.con_id === contract.conId && trail.source !== 'underlying'
      : trail.source !== 'premium' && trail.symbol === symbol,
  )
}

export type PathPoint = { time: number; price: number }

/**
 * The corners of the stop's stepped path on the chart's candles: each stop
 * holds from the candle of its instant to the next one's, the last to the last
 * candle. What came before the first candle is only the stop in force there.
 */
export function placePath(path: readonly (readonly [number, number])[], candles: readonly { time: number }[]): PathPoint[] {
  if (candles.length === 0 || path.length === 0) return []
  const first = candles[0].time
  const before = path.filter(([at]) => at < first).length
  const corners: PathPoint[] = []
  let price: number | null = null
  let index = 0
  for (const [at, next] of path.slice(Math.max(before - 1, 0))) {
    while (index + 1 < candles.length && candles[index + 1].time <= at) index += 1
    const time = candles[index].time
    if (price !== null) corners.push({ time, price })
    corners.push({ time, price: next })
    price = next
  }
  corners.push({ time: candles[candles.length - 1].time, price: price! })
  return corners
}

/** What LIVE is told before a trail is placed, edited or resumed. */
export const MANAGED_DETAIL = "The app will then move this stop by itself, only in your favor";

/** Why a trail can't be turned into IB's `TRAIL` (Hand to IB), null if it can. */
export function handToIbRefusal(trail: TrailRow, session: Session): string | null {
  if (trail.source === "underlying") return "IB has no trailing stop that moves an Underlying stop";
  if (trail.start_price !== null) return "Hand to IB is offered once the trail has started";
  // A share's stop works outside regular hours too; IB's trailing one does not
  if (trail.source === "share" && session !== "open") return "IB only works a trailing stop in regular hours: hand it over then";
  return null;
}

/** A trail's notice as a popup: a pause or a lost price stays among the errors. */
export function trailToast(notice: TrailNoticeMessage, serial: number): Toast {
  const kind = notice.event === 'paused' || notice.event === 'lost' ? 'error' : 'info'
  return { key: `trail:${serial}`, kind, text: notice.text }
}
