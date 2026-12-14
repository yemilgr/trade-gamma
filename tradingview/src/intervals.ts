// On which chart intervals the extension shows itself, as a TradingView drawing's Visibility tab: a
// row per unit, on or off and, for those with a number, from which to which.

/** The rows, in TradingView's order; bounds are the numbers a unit's range can take, null if it has none */
export const UNITS = [
  { id: 'ticks', label: 'Ticks', bounds: null },
  { id: 'seconds', label: 'Seconds', bounds: [1, 59] },
  { id: 'minutes', label: 'Minutes', bounds: [1, 59] },
  { id: 'hours', label: 'Hours', bounds: [1, 24] },
  { id: 'days', label: 'Days', bounds: [1, 366] },
  { id: 'weeks', label: 'Weeks', bounds: [1, 52] },
  { id: 'months', label: 'Months', bounds: [1, 12] },
  { id: 'ranges', label: 'Ranges', bounds: null },
] as const

export type Unit = (typeof UNITS)[number]['id']

export interface UnitVisibility {
  on: boolean
  /** The unit's intervals shown, both ends in; 0 to 0 for a unit with no number */
  from: number
  to: number
}

export type Visibility = Record<Unit, UnitVisibility>

/** A number within bounds, whole; fallback if it isn't one */
function bounded(value: unknown, [min, max]: readonly [number, number], fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.round(value)))
}

/**
 * The visibility in what was stored: each field missing or not of its kind shows everything of its
 * unit, a number out of the unit's bounds is brought into them, and "to" is never under "from"
 */
export function visibilityOf(stored: unknown): Visibility {
  const value = (typeof stored === 'object' && stored !== null ? stored : {}) as Record<string, unknown>
  const rows = UNITS.map(({ id, bounds }) => {
    const row = (typeof value[id] === 'object' && value[id] !== null ? value[id] : {}) as Record<string, unknown>
    const on = typeof row.on === 'boolean' ? row.on : true
    if (!bounds) return [id, { on, from: 0, to: 0 }]
    const from = bounded(row.from, bounds, bounds[0])
    return [id, { on, from, to: Math.max(from, bounded(row.to, bounds, bounds[1])) }]
  })
  return Object.fromEntries(rows) as Visibility
}

const SUFFIXES: Record<string, Unit> = { T: 'ticks', S: 'seconds', D: 'days', W: 'weeks', M: 'months', R: 'ranges' }

/**
 * The unit and number of a TradingView resolution: "5" is 5 minutes, "240" 4 hours (minutes are
 * only counted up to 59), "1D", "30S", "10R"; null if it isn't one
 */
export function intervalOf(resolution: string): { unit: Unit; count: number } | null {
  const match = /^(\d*)([TSDWMR]?)$/.exec(resolution)
  if (!match || !resolution) return null
  const [, digits, suffix] = match
  // "D" alone is one day
  const count = digits ? Number(digits) : 1
  if (suffix) return { unit: SUFFIXES[suffix], count }
  return count < 60 ? { unit: 'minutes', count } : { unit: 'hours', count: count / 60 }
}

/** Whether a chart of this resolution shows the extension; one that can't be read does */
export function isVisibleOn(resolution: string | null, visibility: Visibility): boolean {
  const interval = resolution === null ? null : intervalOf(resolution)
  if (!interval) return true
  const { on, from, to } = visibility[interval.unit]
  if (!on) return false
  const unit = UNITS.find(({ id }) => id === interval.unit)
  return !unit?.bounds || (interval.count >= from && interval.count <= to)
}
