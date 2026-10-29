import type {
  BookSample,
  Candle,
  Group,
  Profile,
  ProfileChoice,
  SearchMatch,
} from './types.ts'
import type { Interval } from './interval.ts'

export class ApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/** Why a request failed, in the error's words. */
export function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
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

/**
 * The candles of the history (CANDLE_HISTORY_SESSIONS sessions) up to a past
 * session (YYYY-MM-DD) or, with none given, up to the one in progress,
 * regular trading hours only.
 */
export function fetchCandles(
  symbol: string,
  interval: Interval,
  session?: string,
): Promise<Candle[]> {
  const date = session ? `&date=${session}` : ''
  return get(`/api/candles/${encodeURIComponent(symbol)}?interval=${interval}${date}`)
}

/**
 * The liquidity recorded of a session (YYYY-MM-DD), or of today's with none
 * given: the groups of trades and the samples of the book.
 */
export async function fetchLiquidity(
  symbol: string,
  session?: string,
): Promise<{ groups: Group[]; samples: BookSample[] }> {
  const date = session ? `?date=${session}` : ''
  const answer = await get<{ groups: Group[]; samples: BookSample[] }>(
    `/api/liquidity/${encodeURIComponent(symbol)}${date}`,
  )
  return { groups: answer.groups, samples: answer.samples }
}

/**
 * The GEX profile of the ticker now (IB takes a few seconds to send its
 * options' data) or, given a snapshot's id, the one recorded.
 */
export function fetchProfile(symbol: string, snapshot?: number): Promise<Profile> {
  const recorded = snapshot === undefined ? '' : `?snapshot=${snapshot}`
  return get(`/api/profile/${encodeURIComponent(symbol)}${recorded}`)
}

/** The dates (YYYY-MM-DD) the ticker has recordings of. */
export function fetchSessions(symbol: string): Promise<string[]> {
  return get(`/api/sessions/${encodeURIComponent(symbol)}`)
}

/** The profiles to choose from in a session: the latest, and one every 15 minutes. */
export function fetchProfiles(symbol: string, session: string): Promise<ProfileChoice[]> {
  return get(`/api/profiles/${encodeURIComponent(symbol)}?date=${session}`)
}

/** The latest session (YYYY-MM-DD) to have opened: the one in progress, or the last one. */
export function fetchSession(symbol: string): Promise<string> {
  return get(`/api/session/${encodeURIComponent(symbol)}`)
}

/** The tickers whose symbol or name matches what's typed, as IB finds them, that can be profiled. */
export function fetchSearch(query: string): Promise<SearchMatch[]> {
  return get(`/api/search?q=${encodeURIComponent(query)}`)
}
