// The Managed Trail on the chart (spec 74, ADR 0034): what its panel keeps,
// what a click sends and the stepped path of the stop. The backend trails
// (trail_engine.py); its line is orderLines.ts's and the path's drawing
// chart/trailPathPrimitive.ts.

import type { Interval } from './interval.ts'
import { prefs } from './prefs.ts'
import type { TrailMode, TrailRow } from './types.ts'

/** Whether a trail trails at once or from a price on the profit side. */
export type TrailStart = 'now' | 'price'

/** The panel: the mode, what is typed for each (empty, the click sets the distance) and when it starts. */
export type TrailSettings = { mode: TrailMode; values: Record<TrailMode, string>; start: TrailStart }

export const TRAIL_MODES: readonly TrailMode[] = ['$', '%']

const KEY = 'trail'

/** The settings kept, dropping what isn't theirs (it may be from another version). */
export function readTrailSettings(kept: unknown): TrailSettings {
  const raw = typeof kept === 'object' && kept !== null ? (kept as Record<string, unknown>) : {}
  const values = typeof raw.values === 'object' && raw.values !== null ? (raw.values as Record<string, unknown>) : {}
  const text = (value: unknown) => (typeof value === 'string' ? value : '')
  return {
    mode: TRAIL_MODES.find((mode) => mode === raw.mode) ?? '$',
    values: { $: text(values.$), '%': text(values['%']) },
    start: raw.start === 'price' ? 'price' : 'now',
  }
}

export function loadTrailSettings(): TrailSettings {
  return readTrailSettings(prefs.get(KEY))
}

export function saveTrailSettings(settings: TrailSettings) {
  prefs.set(KEY, settings)
}

/** The value typed for the mode: null with none (the click's distance), NaN for one that can't trail. */
export function typedValue({ mode, values }: TrailSettings): number | null {
  const text = values[mode].trim()
  if (text === '') return null
  const value = Number(text)
  return value > 0 && !(mode === '%' && value >= 100) ? value : NaN
}

// The start price typed while a trail is armed: of one ticker's click, so not
// kept (the choice of starting at a price is)
let armedStart = ''
const startListeners = new Set<() => void>()
export const typedStart = {
  get: () => armedStart,
  set(text: string) {
    armedStart = text
    for (const listener of startListeners) listener()
  },
  subscribe(listener: () => void) {
    startListeners.add(listener)
    return () => void startListeners.delete(listener)
  },
}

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
  return `The trail's value must be above zero${mode === '%' ? ' and under 100' : ''}`
}

/** What the backend is sent to place a trail. */
export type TrailRequest = {
  quantity: number
  source: 'share' | 'premium'
  price: number
  mode: TrailMode
  value: number | null
  interval: Interval
  move: 'live'
  start_price: number | null
}

export function trailRequestOf(
  click: { price: number; quantity: number },
  settings: TrailSettings,
  option: boolean,
  interval: Interval,
  // What is typed as the start price, and the market a start not typed mirrors the stop about
  start: { text: string; last: number } = { text: '', last: click.price },
): TrailRequest {
  return {
    quantity: click.quantity,
    source: option ? 'premium' : 'share',
    price: click.price,
    mode: settings.mode,
    value: typedValue(settings),
    interval,
    move: 'live',
    start_price: startPriceOf(settings, start.text, click.price, start.last),
  }
}

/** The panel of a trail being edited; `start` only counts while it waits. */
export type TrailForm = { mode: TrailMode; value: string; start: TrailStart; startText: string }

export function editFormOf(trail: TrailRow): TrailForm {
  return {
    mode: trail.mode,
    value: String(trail.value),
    start: trail.start_price === null ? 'now' : 'price',
    startText: trail.start_price === null ? '' : String(trail.start_price),
  }
}

/** The form in another mode, with that mode's value: its own, else 1 % or how far behind it is in $. */
export function switchMode(form: TrailForm, mode: TrailMode, trail: TrailRow): TrailForm {
  if (mode === form.mode) return form
  return { ...form, mode, value: String(mode === trail.mode ? trail.value : mode === '%' ? 1 : trail.distance) }
}

/** What the backend is sent to change a trail: only what changed. */
export type TrailEdit = { quantity: number; mode?: TrailMode; value?: number; stop?: number; start_price?: number | null }

/** What saving the form sends: null with nothing changed, or why it can't be sent. */
export function editOf(form: TrailForm, trail: TrailRow, quantity: number): TrailEdit | { problem: string } | null {
  const value = typedValue({ mode: form.mode, values: { $: form.value, '%': form.value }, start: 'now' })
  if (value === null || Number.isNaN(value)) return { problem: valueProblem(form.mode) }
  const edit: TrailEdit = { quantity }
  if (form.mode !== trail.mode || value !== trail.value) Object.assign(edit, { mode: form.mode, value })
  // A trail that has started never waits again
  if (trail.start_price !== null) {
    const start = form.start === 'now' ? null : priceOf(form.startText)
    if (Number.isNaN(start)) return { problem: START_PROBLEM }
    if (start !== trail.start_price) edit.start_price = start
  }
  return Object.keys(edit).length === 1 ? null : edit
}

/** The trails a chart draws the path of: its contract's, else its ticker's shares'. */
export function trailsShown(trails: readonly TrailRow[], contract: { conId: number } | null, symbol: string): TrailRow[] {
  return trails.filter((trail) =>
    contract !== null ? trail.con_id === contract.conId : trail.source === 'share' && trail.symbol === symbol,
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
