// The tick of an instrument, asked here by every model that puts a price on one, as the backend's ticks.py does
// (spec 72): an option's by its price, a future's as IB lists it, a cent for a share.

/** What decides it: whether it is an index's option, and a future's own tick. */
export type Ticking = { index: boolean; tick?: number }

/** The option's tick at a price: a cent, or a nickel from $3 for an index's. */
export function optionTick(price: number, index: boolean): number {
  return index && price >= 3 ? 0.05 : 0.01
}

/** The tick at a price. */
export function tickAt(price: number, { index, tick }: Ticking): number {
  return tick ?? optionTick(price, index)
}

/** A number without the noise of floats, with the decimals of the finest tick (ZT's is 0.00390625). */
export function exact(value: number): number {
  return Number(value.toFixed(10))
}

/** A price on the tick there, without the noise of the product (2.3 / 0.01 is 229.99999999999997). */
export function onTick(price: number, ticking: Ticking): number {
  const tick = tickAt(price, ticking)
  return exact(Math.round(price / tick) * tick)
}

/** What a price per unit is multiplied by: 100 for an option, a future's own, 1 for a share; null while unknown. */
export function multiplierOf(row: { sec_type: string; multiplier?: number | null }): number | null {
  if (row.sec_type === 'FUT') return row.multiplier ?? null
  return row.sec_type === 'OPT' ? 100 : 1
}
