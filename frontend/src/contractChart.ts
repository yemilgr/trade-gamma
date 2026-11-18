// A Gráfico de contrato (spec 31): a chart showing an option the account
// holds rather than a ticker. Kept with the chart in the layout. Pure.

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

/**
 * The key a contract's drawings are saved under, apart from its underlying's
 * (option prices and the stock's share no axis): `opt:<conId>`.
 */
export function drawingKeyOf(target: Pick<ContractTarget, 'conId'>): string {
  return `opt:${target.conId}`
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
const OPEN_MINUTE = 9 * 60 + 30

/**
 * Candles with price (heard at ts, Unix seconds) folded into the last one: its
 * close moves, and its range widens. A price past the last candle opens the
 * one it falls in (volume 0 if the history has volume, else none), if that is still regular hours (of a later day too: a chart
 * opened before the session's first bar, or on a weekend, still goes live); one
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
  if (minuteET(ts) >= CLOSE_MINUTE) return candles
  const step = intervalSeconds(interval)
  // A TRADES history has volume: the new candle has none counted yet (a bar
  // of 0, not a hole). A MIDPOINT one has none, and stays so
  const volume = last.volume === null ? null : 0
  if (dayET(ts) !== dayET(last.time)) {
    // A later day: its first candle, if the price is within its regular hours
    const sinceOpen = (minuteET(ts) - OPEN_MINUTE) * 60 + (ts % 60)
    if (sinceOpen < 0) return candles
    const open = ts - sinceOpen
    const time = open + Math.floor(sinceOpen / step) * step
    return [...candles, { time, open: price, high: price, low: price, close: price, volume }]
  }
  const index = Math.floor((ts - last.time) / step)
  if (index === 0) {
    return [
      ...candles.slice(0, -1),
      { ...last, high: Math.max(last.high, price), low: Math.min(last.low, price), close: price },
    ]
  }
  const time = last.time + index * step
  if (dayET(time) !== dayET(last.time) || minuteET(time) >= CLOSE_MINUTE) return candles
  return [...candles, { time, open: price, high: price, low: price, close: price, volume }]
}

/**
 * The price the contract chart's axis label shows: the live price heard for
 * this contract, else the last candle's close (until the first live price
 * arrives), else none.
 */
export function contractPrice(
  live: { conId: number; price: number } | null,
  conId: number | null,
  candles: readonly Candle[],
): number | null {
  if (conId === null) return null
  if (live !== null && live.conId === conId) return live.price
  return candles.at(-1)?.close ?? null
}

/** Whether the account, as last heard and up to date, no longer holds the position shown. */
export function positionClosed(target: ContractTarget, account: AccountMessage | null): boolean {
  // Stale: IB dropped and the positions are reloaded on its return
  if (!account?.available || account.stale) return false
  return !account.positions.some((position) => position.id === target.conId)
}

/** What the chart says of the contract's position, beside its own notices. */
export function contractNotices({ closed }: { closed: boolean }): string[] {
  return closed ? ['Position closed'] : []
}

// A contract kept with its chart: `over` is the ticker the chart showed when
// it was opened (not the contract's underlying, which may differ)
export type ChartContract = ContractTarget & { over: string }

/** The chart contract value is, if it is a valid one; else null. */
export function contractTargetOf(value: unknown): ChartContract | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const { conId, name, avgPrice, symbol, over } = value as Record<string, unknown>
  if (typeof conId !== 'number' || !Number.isInteger(conId)) return null
  if (typeof name !== 'string' || !name.trim()) return null
  if (typeof symbol !== 'string' || !symbol.trim()) return null
  if (typeof avgPrice !== 'number' || !Number.isFinite(avgPrice)) return null
  if (typeof over !== 'string' || !over.trim()) return null
  return { conId, name, avgPrice, symbol, over }
}

/**
 * The contract a chart shows: the one kept with it, if the chart still shows
 * the ticker it was opened over. Any other change of the chart's ticker ends it.
 */
export function contractOfChart(chart: {
  symbol: string
  contract: ChartContract | null
}): ContractTarget | null {
  return chart.contract !== null && chart.contract.over === chart.symbol ? chart.contract : null
}
