// The candle in progress follows the spot (the Level 1 line) rather than
// waiting for IB's candle stream, which sends it every few seconds at best.

import type { Candle } from './types.ts'

/**
 * last with price as its close (and its high or low if price went past
 * them), if last is the candle in progress at now (Unix seconds), `step`
 * seconds long; else null: an older one, a future one or the same price
 * changes nothing. Never opens a candle: IB's stream does.
 */
export function followSpot(last: Candle | undefined, price: number, now: number, step: number): Candle | null {
  if (!last || !Number.isFinite(price)) return null
  if (now < last.time || now >= last.time + step) return null
  if (price === last.close && price <= last.high && price >= last.low) return null
  return { ...last, close: price, high: Math.max(last.high, price), low: Math.min(last.low, price) }
}
