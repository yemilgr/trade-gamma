// The backend's answers about a ticker's GEX, asking IB for nothing: what's loaded, the IB
// connection and the latest recorded profile. Loading a ticker is what makes the backend's cycle
// take its snapshots (spec 26).

import type { GexState, Profile } from './protocol'

type Fetch = typeof fetch

interface Loaded {
  gex: string[]
  recorded_gex: string[]
}

/** The error the backend sent, or the status */
async function errorOf(response: Response): Promise<string> {
  try {
    const body = await response.json()
    if (typeof body?.error === 'string') return body.error
  } catch {
    // Not JSON
  }
  return `the backend answered ${response.status}`
}

async function json<T>(response: Response): Promise<T> {
  if (!response.ok) throw new Error(await errorOf(response))
  return (await response.json()) as T
}

/** What the backend has of ticker's GEX now */
export async function gexState(base: string, ticker: string, fetchFn: Fetch = fetch): Promise<GexState> {
  const path = encodeURIComponent(ticker)
  let responses: Response[]
  try {
    responses = await Promise.all([
      fetchFn(`${base}/api/health`),
      fetchFn(`${base}/api/loaded`),
      fetchFn(`${base}/api/profile/${path}?snapshot=latest`),
    ])
  } catch {
    // Nothing listening
    return { kind: 'backend-down' }
  }
  const [healthResponse, loadedResponse, profileResponse] = responses
  try {
    const { ib } = await json<{ ib: string }>(healthResponse)
    const loaded = await json<Loaded>(loadedResponse)
    const isLoaded = loaded.gex.includes(ticker) || loaded.recorded_gex.includes(ticker)
    // No recording of it yet
    const profile = profileResponse.status === 404 ? null : await json<Profile>(profileResponse)
    if (!isLoaded) return { kind: 'not-loaded', profile, ib }
    return profile ? { kind: 'ready', profile, ib } : { kind: 'waiting', ib }
  } catch (error) {
    return { kind: 'error', message: error instanceof Error ? error.message : String(error) }
  }
}

/** Load ticker's GEX, then what the backend has of it */
export async function loadGex(base: string, ticker: string, fetchFn: Fetch = fetch): Promise<GexState> {
  let response: Response
  try {
    response = await fetchFn(`${base}/api/loaded/${encodeURIComponent(ticker)}/gex`, { method: 'PUT' })
  } catch {
    return { kind: 'backend-down' }
  }
  if (!response.ok) return { kind: 'error', message: await errorOf(response) }
  return gexState(base, ticker, fetchFn)
}
