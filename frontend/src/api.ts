import type { Candle, Interval, Profile } from './types.ts'

export class ApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function get<T>(path: string): Promise<T> {
  const response = await fetch(path)
  if (!response.ok) {
    // Errors come as {"error": "…"} (docs/SPEC.md §7.8)
    const body = await response.json().catch(() => null)
    throw new ApiError(response.status, body?.error ?? response.statusText)
  }
  return response.json()
}

/** The candles of the session in progress, regular trading hours only. */
export function fetchCandles(symbol: string, interval: Interval): Promise<Candle[]> {
  return get(`/api/candles/${encodeURIComponent(symbol)}?interval=${interval}`)
}

/** The GEX profile of the ticker now: IB takes a few seconds to send its options' data. */
export function fetchProfile(symbol: string): Promise<Profile> {
  return get(`/api/profile/${encodeURIComponent(symbol)}`)
}
