// A Gráfico de contrato (spec 31): the active chart showing an option the
// account holds rather than a ticker. Temporary state of the app, never in the
// layout, the recents or the settings. Pure.

import type { Level } from './chart/levels.ts'
import { intervalSeconds, type Interval } from './interval.ts'
import { dayET, minuteET } from './time.ts'
import type { AccountMessage, Candle } from './types.ts'

// The option a chart shows: IB's contract id (the position row's id), its
// name, the average entry price per unit, and the ticker of its underlying
export type ContractTarget = {
  conId: number
  name: string
  avgPrice: number
  symbol: string
}

/** The line at the price paid, labelled with it. */
export function entryLevel(avgPrice: number): Level {
  return {
    kind: 'entry',
    price: avgPrice,
    label: `Avg entry ${avgPrice.toFixed(2)}`,
    title: 'Avg entry',
    color: '--warning',
    style: 'dashed',
  }
}

// The regular session's close, in minutes since midnight ET
const CLOSE_MINUTE = 16 * 60

/**
 * Candles with price (heard at ts, Unix seconds) folded into the last one: its
 * close moves, and its range widens. A price past the last candle opens the
 * one it falls in, if that is still the regular session of the same day; one
 * before the last candle, or after the close, changes nothing (the same
 * array). There is no candle stream for a contract: the live price is all
 * there is.
 */
export function foldSpot(
  candles: readonly Candle[],
  price: number,
  ts: number,
  interval: Interval,
): readonly Candle[] {
  const last = candles.at(-1)
  if (last === undefined || ts < last.time) return candles
  if (dayET(ts) !== dayET(last.time) || minuteET(ts) >= CLOSE_MINUTE) return candles
  const step = intervalSeconds(interval)
  const index = Math.floor((ts - last.time) / step)
  if (index === 0) {
    return [
      ...candles.slice(0, -1),
      { ...last, high: Math.max(last.high, price), low: Math.min(last.low, price), close: price },
    ]
  }
  const time = last.time + index * step
  if (dayET(time) !== dayET(last.time) || minuteET(time) >= CLOSE_MINUTE) return candles
  return [...candles, { time, open: price, high: price, low: price, close: price, volume: null }]
}

/** Whether the account, as last heard, no longer holds the position shown. */
export function positionClosed(target: ContractTarget, account: AccountMessage | null): boolean {
  if (!account?.available) return false
  return !account.positions.some((position) => position.id === target.conId)
}

/** What the chart says of the contract's position, beside its own notices. */
export function contractNotices({ closed }: { closed: boolean }): string[] {
  return closed ? ['Position closed'] : []
}
