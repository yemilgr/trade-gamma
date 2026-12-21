// What the companion's panel shows of the setup detectors (spec 70), and what
// they are given of the page's: which charts they look at and the levels the
// candles don't have. Pure.

import { sourceChart, watchedCharts, type ShownChart, type WatchedChart } from './alerts.ts'
import type { Card } from './companion.ts'
import { invalidatedAt, type Detection, type DetectorContext, type Setup } from './detectors.ts'
import type { Drawing } from './drawings.ts'
import { timeET } from './time.ts'
import type { Candle, Metric, MetricProfile } from './types.ts'

/** Each ticker's source chart: among the live ones, or in a replay, among those showing its session. */
export function detectorCharts(charts: readonly (ShownChart | undefined)[], replaying: boolean): WatchedChart[] {
  const watched = replaying
    ? charts.flatMap((chart, index) =>
        chart?.shownSymbol && chart.loaded ? [{ index, symbol: chart.shownSymbol, interval: chart.loaded.interval }] : [],
      )
    : watchedCharts(charts)
  return [...new Set(watched.map((chart) => chart.symbol))].map((symbol) => sourceChart(watched, symbol)!)
}

/**
 * When each card's invalidation held, by its id, on the confirmation candles
 * of its ticker's source chart by now (Unix seconds): none for a ticker on no
 * live chart.
 */
export function invalidatedCards(
  cards: readonly Card[],
  charts: readonly (ShownChart | undefined)[],
  candlesOf: (index: number) => readonly Candle[],
  now: number,
): Map<string, number> {
  const sources = detectorCharts(charts, false)
  const held = new Map<string, number>()
  for (const card of cards) {
    if (card.kind !== 'recommendation' || typeof card.invalidation !== 'object' || !card.invalidation) continue
    const source = sources.find((chart) => chart.symbol === card.symbol)
    if (!source) continue
    const { index, interval } = source
    const time = invalidatedAt(card.invalidation, candlesOf(index), interval, now, card.time / 1000)
    if (time !== null) held.set(card.id, time)
  }
  return held
}

// What of a GEX profile the detectors take
type GexProfile = { metrics: Record<Metric, Pick<MetricProfile, 'zero_gamma' | 'majors'>> }

/** What was known besides the candles: the profile's levels by the chart's metric, the live walls and the lines. */
export function detectorContext(
  profile: GexProfile | null,
  metric: Metric,
  walls: readonly number[],
  drawings: readonly Drawing[] | undefined,
): DetectorContext {
  const lines = (drawings ?? []).flatMap((one) => (one.kind === 'hline' ? [one.price] : []))
  if (!profile) return { walls, lines }
  const { zero_gamma, majors } = profile.metrics[metric]
  return {
    metric,
    zeroGamma: zero_gamma,
    majorPositive: majors[0]?.positive ?? null,
    majorNegative: majors[0]?.negative ?? null,
    walls,
    lines,
  }
}

/** A ticker's part of the panel: its regime and a line for each setup. */
export type TickerSetups = { symbol: string; regime: Detection['regime']; lines: string[] }

const priceText = (price: number) => price.toFixed(price < 1 ? 4 : 2)

function setupLine({ rule, state, level, since, time, signal }: Setup): string {
  if (state === 'armed') {
    const name = rule === 'E3' || rule === 'E2' ? level.name : `${level.name} ${priceText(level.price)}`
    return rule === 'E3'
      ? `${rule}: crossed ${name} at ${timeET(since)}, waiting for the retest`
      : `${rule}: touched ${name} at ${timeET(since)}, waiting for a close away`
  }
  const { direction, entry, stop, target, blocked } = signal!
  const where = signal!.level.name === 'VWAP' ? 'VWAP' : `${signal!.level.name} ${priceText(signal!.level.price)}`
  const head = `${rule}: ${direction} at ${where} ${state} at ${timeET(time)}`
  if (state === 'blocked') return `${head} · ${blocked.join(', ')}`
  return `${head} · entry ${priceText(entry)}, stop ${priceText(stop)}, target ${priceText(target!)}`
}

/** The panel's lines of a ticker, from what was detected; null at an interval with no confirmation candle. */
export function setupLines(symbol: string, detection: Detection | null): TickerSetups {
  if (!detection) return { symbol, regime: null, lines: ['Setups need a 1m, 2m or 5m chart'] }
  const shown = detection.setups
    .filter(({ state }) => state === 'armed' || state === 'confirmed' || state === 'blocked')
    .sort((a, b) => a.since - b.since)
    .map(setupLine)
  return {
    symbol,
    regime: detection.regime,
    lines: [...(shown.length ? shown : ['No setups armed or confirmed']), ...detection.missing],
  }
}
