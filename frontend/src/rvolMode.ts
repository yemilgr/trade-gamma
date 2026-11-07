// How RVOL is shown: tinting the volume bars, accenting the candles, or as a
// histogram of its own below the volume

export type RvolMode = 'volume' | 'candles' | 'histogram'

export const RVOL_MODES: Record<RvolMode, string> = {
  volume: 'volume bars',
  candles: 'candles',
  histogram: 'histogram',
}

export const DEFAULT_RVOL_MODE: RvolMode = 'volume'

/** The mode value names; the default if it names none. */
export function rvolModeOf(value: unknown): RvolMode {
  return typeof value === 'string' && Object.hasOwn(RVOL_MODES, value) ? (value as RvolMode) : DEFAULT_RVOL_MODE
}
