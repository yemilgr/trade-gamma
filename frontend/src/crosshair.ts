// The crosshair of the chart under the pointer, shown on the others (spec
// 17): at the same instant, each on its own candle of it, and at the same
// price on those of the same ticker. Pure but for CrosshairSync, which
// hands it from one chart to the rest

/**
 * The start of the candle, of times (their starts in Unix seconds, in
 * order) interval seconds long, that the instant falls in; none before
 * the first, after the last ends (a past session has no candle of today)
 * or in a gap between two (a session's close, a candle missing).
 */
export function candleAt(time: number, times: readonly number[], interval: number): number | null {
  // The last candle that started at or before it
  let low = 0
  let high = times.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (times[middle] <= time) low = middle + 1
    else high = middle
  }
  const start = times[low - 1]
  return start !== undefined && time < start + interval ? start : null
}

// An instant on a chart and a price, or none: the crosshair of another
// chart with no price is its vertical line alone
export type CrosshairPoint = { time: number; price: number | null }

// Where the pointer is on a chart: the instant, in Unix seconds, its
// ticker and the price, null in a pane under the candles'; null once it's left
export type CrosshairAt = { time: number; symbol: string; price: number | null } | null

/** Hands the crosshair of the chart under the pointer to the other charts. */
export class CrosshairSync {
  private readonly listeners = new Map<number, (at: CrosshairAt) => void>()

  /** Hear where the pointer is on the other charts, as chart; returns what stops hearing it. */
  listen(chart: number, listener: (at: CrosshairAt) => void): () => void {
    this.listeners.set(chart, listener)
    return () => {
      if (this.listeners.get(chart) === listener) this.listeners.delete(chart)
    }
  }

  /** Tell the charts but chart where the pointer is on it. */
  publish(chart: number, at: CrosshairAt) {
    for (const [other, listener] of this.listeners) if (other !== chart) listener(at)
  }
}
