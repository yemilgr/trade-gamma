// The liquidity layers drawn over the chart and how: the liquidity map behind
// the candles, as walls or points, and the bubbles over them, each on or off;
// which kinds of bubble; and from where each shows

import { MIN_INTENSITY, THRESHOLD_PERCENTILE, WALL_OPTIONS, type BubbleKind } from './liquidity.ts'

export type Layers = {
  map: boolean
  bubbles: boolean
  kinds: Record<BubbleKind, boolean>
  // The percentile of the session's volumes a group is a bubble from: one of BUBBLE_PERCENTILES
  bubblePercentile: number
  // The intensity under which the map paints no cell, as points: one of MAP_FLOORS
  mapFloor: number
  // The map as its walls alone, or a point for each level of each sample
  mapMode: MapMode
  // The share of the scale a wall's size is from: one of WALL_FLOORS
  wallFloor: number
  // The seconds a wall is held at least: one of WALL_SECONDS
  wallSeconds: number
}

export type MapMode = 'walls' | 'points'

// The choices of each, in order
export const BUBBLE_PERCENTILES = [0.95, 0.98, 0.99, 0.995, 0.999]
export const MAP_FLOORS = [0.05, 0.1, 0.2, 0.3, 0.5]
export const MAP_MODES: Record<MapMode, string> = { walls: 'walls', points: 'points' }
export const WALL_FLOORS = [0.4, 0.6, 0.8]
export const WALL_SECONDS = [15, 30, 60, 120, 300]

// Where this browser keeps them
const KEY = 'trade-gamma.liquidity-layers'

/**
 * The layers this browser kept. Anything it keeps no valid value for (all
 * of it in a private window, or what it kept from before that setting
 * existed) is as at first: on, the 99th percentile, the map as walls of
 * 0.6 held a minute, and as points from 0.1.
 */
export function loadLayers(): Layers {
  let parsed: unknown = null
  try {
    parsed = JSON.parse(localStorage.getItem(KEY) ?? 'null')
  } catch {
    // Unreadable: start as at first
  }
  return layersOf(parsed)
}

/** Value read as liquidity layers, as loadLayers reads what's kept. */
export function layersOf(value: unknown): Layers {
  const kept = value && typeof value === 'object' ? (value as Record<string, unknown>) : null
  const on = (value: unknown) => (typeof value === 'boolean' ? value : true)
  const among = (value: unknown, choices: number[], first: number) =>
    typeof value === 'number' && choices.includes(value) ? value : first
  const kinds = (kept?.kinds && typeof kept.kinds === 'object' ? kept.kinds : {}) as Record<string, unknown>
  return {
    map: on(kept?.map),
    bubbles: on(kept?.bubbles),
    kinds: { buy: on(kinds.buy), sell: on(kinds.sell), mid: on(kinds.mid), off: on(kinds.off) },
    bubblePercentile: among(kept?.bubblePercentile, BUBBLE_PERCENTILES, THRESHOLD_PERCENTILE),
    mapFloor: among(kept?.mapFloor, MAP_FLOORS, MIN_INTENSITY),
    mapMode: typeof kept?.mapMode === 'string' && kept.mapMode in MAP_MODES ? (kept.mapMode as MapMode) : 'walls',
    wallFloor: among(kept?.wallFloor, WALL_FLOORS, WALL_OPTIONS.floor),
    wallSeconds: among(kept?.wallSeconds, WALL_SECONDS, WALL_OPTIONS.minSeconds),
  }
}

/** Keeps the layers in this browser, if it lets them be kept. */
export function saveLayers(layers: Layers) {
  try {
    localStorage.setItem(KEY, JSON.stringify(layers))
  } catch {
    // Not kept: the next page load starts as at first
  }
}
