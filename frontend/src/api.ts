import type { TrailEdit, TrailRequest } from './trail.ts'
import type { SnapshotAt } from './replay.ts'
import type { Briefing, CompanionCall, CompanionStatus, JournalRow, Recorded } from './companion.ts'
import type { Wake } from './companionEvents.ts'
import type { Hours } from './marketStatus.ts'
import type {
  BracketPreview,
  BreakEvenPreview,
  BookSample,
  Candle,
  Group,
  Internals,
  Profile,
  ProfileChoice,
  SearchMatch,
  ProtectPreview,
  TrailPreview,
  ProtectResult,
} from './types.ts'
import type { ProtectRequest } from './protectiveOrders.ts'
import type { Drawing } from './drawings.ts'
import type { FillMark } from './fillMarks.ts'
import type { JournalCapital, Movement } from './performanceCurve.ts'
import type { TradeSetup, TradingJournal } from './tradeJournal.ts'
import type { Change } from './drawingsSync.ts'
import type { WatchlistChange } from './watchlist.ts'
import type { Interval } from './interval.ts'
import type { Chain, OpenPreview, OpenRequest } from './openOrder.ts'
import type { Overrides, Values } from './settings.ts'
import type { LoadKind } from './loaded.ts'

export class ApiError extends Error {
  readonly status: number
  // The field a 422 names, if any (the settings')
  readonly field: string | null
  // A profile that 404s because the ticker's GEX isn't loaded (spec 26)
  readonly notLoaded: boolean
  // An Open refused whose entry filled, or may still: not to be sent again
  readonly sent: boolean

  constructor(status: number, message: string, field: string | null = null, notLoaded = false, sent = false) {
    super(message)
    this.status = status
    this.field = field
    this.notLoaded = notLoaded
    this.sent = sent
  }
}

/** Why a request failed, in the error's words. */
/**
 * Whether a save failed because the backend won't take the change (a 4xx: a
 * drawing it doesn't accept), which sending it again won't change; not the
 * backend down, failing (a 5xx, the proxy's 502 without one) or asking to
 * wait (408, 429).
 */
export function refusedForGood(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    error.status >= 400 &&
    error.status < 500 &&
    error.status !== 408 &&
    error.status !== 429
  )
}

export function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** The reason of an Open refused though it was sent, or may have been; null if it can be sent again. */
export function sentReasonOf(error: unknown): string | null {
  return error instanceof ApiError && error.sent ? error.message : null
}

async function fetchOk(path: string): Promise<Response> {
  const response = await fetch(path)
  if (!response.ok) {
    // Errors come as {"error": "…"} (docs/SPEC.md §7.8)
    const body = await response.json().catch(() => null)
    throw new ApiError(response.status, body?.error ?? response.statusText, null, body?.not_loaded === true)
  }
  return response
}

async function get<T>(path: string): Promise<T> {
  return (await fetchOk(path)).json()
}

/**
 * The candles of the history (CANDLE_HISTORY_SESSIONS sessions) up to a past
 * session (YYYY-MM-DD) or, with none given, up to the one in progress,
 * regular trading hours only.
 */
export async function fetchCandles(
  symbol: string,
  interval: Interval,
  session?: string,
): Promise<{ candles: Candle[]; premarketError: string | null }> {
  const date = session ? `&date=${session}` : ''
  const response = await fetchOk(`/api/candles/${encodeURIComponent(symbol)}?interval=${interval}${date}`)
  // The regular candles came but the pre-market ones didn't (spec 30): the reason
  return { candles: await response.json(), premarketError: response.headers.get('X-Premarket-Error') }
}

/**
 * The ticker's daily candles up to a session (the latest if none), for the ATR, the previous close and the moving
 * averages on the daily source: a stock's 1d candles, and a future's made of each session's regular hours,
 * 9:30 to 16:00 ET (spec 71).
 */
export async function fetchDailyCandles(symbol: string, session?: string): Promise<Candle[]> {
  const date = session ? `?date=${session}` : ''
  const response = await fetchOk(`/api/candles/${encodeURIComponent(symbol)}/daily${date}`)
  return response.json()
}

/**
 * A contract's candles by IB's contract id (spec 31), regular hours only, and
 * what they are of: TRADES, or MIDPOINT (no volume) where IB had no trades.
 */
export async function fetchContractCandles(
  conId: number,
  interval: Interval,
): Promise<{ candles: Candle[]; source: string | null }> {
  const response = await fetchOk(`/api/candles/contract/${conId}?interval=${interval}`)
  return { candles: await response.json(), source: response.headers.get('X-Candles-Source') }
}

/**
 * The tramo of candles before `before` (Unix seconds): the 10 sessions before
 * its session, and whether IB has no more history (`end`; false too when the
 * backend couldn't ask), spec 28.
 */
export async function fetchEarlierCandles(
  symbol: string,
  interval: Interval,
  before: number,
): Promise<{ candles: Candle[]; end: boolean }> {
  const path = `/api/candles/${encodeURIComponent(symbol)}?interval=${interval}&before=${before}`
  const response = await fetchOk(path)
  return { candles: await response.json(), end: response.headers.get('X-Candles-End') === 'true' }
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

/** The market internals by minute (spec 65) of a regular session: by default today's, or the last one's if today has none. */
export function fetchInternals(session?: string): Promise<Internals> {
  return get<Internals>(session === undefined ? '/api/internals' : `/api/internals?session=${session}`)
}

/**
 * The GEX profile of the ticker now (IB takes a few seconds to send its
 * options' data) or, given a snapshot's id, the one recorded.
 */
/** Asks the backend to try IB now: its status once the attempt has finished. */
export async function reconnectIb(): Promise<'connected' | 'disconnected'> {
  const response = await fetch('/api/ib/reconnect', { method: 'POST' })
  if (!response.ok) throw new ApiError(response.status, response.statusText)
  return (await response.json()).ib
}

/** The US market's regular and extended sessions, as IB lists them (the top bar's indicator). */
export function fetchMarketHours(): Promise<Hours> {
  return get('/api/market-hours')
}

export function fetchProfile(symbol: string, snapshot?: number): Promise<Profile> {
  const recorded = snapshot === undefined ? '' : `?snapshot=${snapshot}`
  return get(`/api/profile/${encodeURIComponent(symbol)}${recorded}`)
}

/** The dates (YYYY-MM-DD) the ticker has recordings of. */
export function fetchSessions(symbol: string): Promise<string[]> {
  return get(`/api/sessions/${encodeURIComponent(symbol)}`)
}

/** Every snapshot recorded of a session, oldest first: what its replay goes through (spec 64). */
export async function fetchSnapshots(symbol: string, session: string): Promise<SnapshotAt[]> {
  const found = await get<{ id: number; ts: string }[]>(
    `/api/snapshots/${encodeURIComponent(symbol)}?date=${session}`,
  )
  return found.map(({ id, ts }) => ({ id, time: Date.parse(ts) / 1000 }))
}

/** The profiles to choose from in a session: the latest, and one every 15 minutes. */
export function fetchProfiles(symbol: string, session: string): Promise<ProfileChoice[]> {
  return get(`/api/profiles/${encodeURIComponent(symbol)}?date=${session}`)
}

/** What a continuous future's chart needs (spec 71): its tick and sessions. */
export type FutureInfo = {
  symbol: string
  month: string
  // The month it is of, YYYYMM: what the roll notice names
  contract_month?: string
  name: string
  min_tick: number
  decimals: number
  multiplier: number
  // The sessions from now on, in Unix seconds
  sessions: { start: number; end: number }[]
}

export function fetchFuture(symbol: string): Promise<FutureInfo> {
  return get(`/api/future/${encodeURIComponent(symbol)}`)
}

/** The latest session (YYYY-MM-DD) to have opened: the one in progress, or the last one. */
export function fetchSession(symbol: string): Promise<string> {
  return get(`/api/session/${encodeURIComponent(symbol)}`)
}

/** Today's session's executions, an order's together (spec 33). */
export async function fetchFillMarks(): Promise<FillMark[]> {
  const answer = await get<{ marks: FillMark[] }>('/api/fill-marks')
  return answer.marks
}

/** The connected account's trades, flat to flat (spec 77). */
export function fetchTradingJournal(): Promise<TradingJournal> {
  return get('/api/trading-journal')
}

/** The capital the user entered for the connected account (spec 82). */
export function fetchJournalCapital(): Promise<JournalCapital> {
  return get('/api/trading-journal/capital')
}

/** Keep it, in place of what there was. */
export function saveJournalCapital(mode: 'paper' | 'live', starting: number, movements: Movement[]): Promise<void> {
  return write('PUT', '/api/trading-journal/capital', { mode, starting, movements })
}

/** A trade's setup: the user's, or with `detected` what the detectors found. */
export function saveTradeSetup(id: string, setup: TradeSetup, detected = false): Promise<void> {
  return write('PUT', `/api/trading-journal/${encodeURIComponent(id)}/setup`, { setup, detected })
}

/** The ticker's drawings, in the order they were made. */
export function fetchDrawings(symbol: string): Promise<Drawing[]> {
  return get(`/api/drawings/${encodeURIComponent(symbol)}`)
}

// A write that answers nothing (204)
async function write(method: 'PUT' | 'DELETE', path: string, body?: unknown): Promise<void> {
  const response = await fetch(path, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!response.ok) {
    const answer = await response.json().catch(() => null)
    throw new ApiError(response.status, answer?.error ?? response.statusText, answer?.field ?? null)
  }
}

/** Empties the backend's kept logs. */
export function clearLogs(): Promise<void> {
  return write('DELETE', '/api/logs')
}

/** The rules the companion judges by (spec 63). */
export function fetchPlaybook(): Promise<{ text: string }> {
  return get('/api/companion/playbook')
}

export function savePlaybook(text: string): Promise<void> {
  return write('PUT', '/api/companion/playbook', { text })
}

/** Everything the backend keeps for the page (ADR 0013): the kept state's keys and their values. */
export function fetchKeptState(): Promise<Record<string, unknown>> {
  return get('/api/kept-state')
}

/** The version of the frontend's code, the backend's read of it (frontendVersion.ts). */
export function fetchFrontendVersion(): Promise<{ version: string }> {
  return get('/api/frontend-version')
}

/** Keeps the value under the key, whole; `clientId` is this page, so the backend doesn't echo it back over /ws. */
export function keepState(key: string, value: unknown, clientId: string): Promise<void> {
  return write('PUT', `/api/kept-state/${encodeURIComponent(key)}`, { value, client_id: clientId })
}

/** Forgets the key. */
export function forgetKeptState(key: string, clientId: string): Promise<void> {
  return write('DELETE', `/api/kept-state/${encodeURIComponent(key)}?client_id=${encodeURIComponent(clientId)}`)
}

/** Load (or let go of) a ticker's GEX or liquidity: the backend asks IB for it from now on, or stops (spec 26). */
export function setLoaded(symbol: string, kind: LoadKind, on: boolean): Promise<void> {
  return write(on ? 'PUT' : 'DELETE', `/api/loaded/${encodeURIComponent(symbol)}/${kind}`)
}

/** Save a change to a ticker's drawings: one made or replaced, one deleted, or all deleted. */
export function saveDrawingChange(change: Change): Promise<void> {
  const drawings = `/api/drawings/${encodeURIComponent(change.symbol)}`
  switch (change.type) {
    case 'put':
      return write('PUT', `${drawings}/${change.drawing.id}`, change.drawing)
    case 'delete':
      return write('DELETE', `${drawings}/${change.id}`)
    case 'clear':
      return write('DELETE', drawings)
  }
}

/**
 * Close a holding at market, or half of it (spec 25). `quantity` is the signed
 * holding the dialog confirmed; the backend refuses (a 409 with its reason) if
 * it has changed. Resolves with what was sent.
 */
export async function closeHolding(
  id: number,
  quantity: number,
  percent: number,
): Promise<{ action: 'BUY' | 'SELL'; quantity: number; notice?: string | null }> {
  return post(`/api/close/${id}`, percent < 100 ? { quantity, percent } : { quantity })
}

/**
 * Cancel a live order of the account (the row's `id`), whichever application
 * placed it, with the rest of its Bracket if it has one. The backend refuses
 * (a 409 with its reason) one IB doesn't confirm cancelling. Resolves with the
 * ids cancelled.
 */
export async function cancelOrder(orderId: number, target = false): Promise<unknown> {
  // With `target`, only the target of a held option's underlying stop goes (spec 75)
  return post(`/api/orders/${orderId}${target ? '?target=true' : ''}`, undefined, 'DELETE')
}

/**
 * Change the price of a live order (the row's `id`) to `price`: a limit's
 * price or a stop's trigger, never its quantity or type (spec 32, ADR 0007).
 * The backend snaps it to the tick and refuses (a 409 with its reason) a wrong
 * side, an order it can't modify, or one IB doesn't confirm. Resolves with the
 * price as snapped.
 */
export async function changeOrderPrice(
  orderId: number,
  price: number,
  target = false,
): Promise<{ order_id: number; price: number }> {
  return post(`/api/orders/${orderId}/price`, { price, ...(target ? { target } : {}) }, 'PUT')
}

/**
 * Change what a live order (the row's `id`), and the rest of its Bracket or OCA
 * group, has left to fill (ADR 0019). A 409 with the backend's reason when
 * refused or IB doesn't confirm.
 */
export async function changeOrderQuantity(orderId: number, quantity: number): Promise<{ quantity: number }> {
  return post(`/api/orders/${orderId}/quantity`, { quantity }, 'PUT')
}

/** The settings: the environment's values and the ones in effect. */
export function fetchSettings(): Promise<{ env: Values; effective: Values }> {
  return get('/api/settings')
}

/** Replace the backend's whole set of overrides (spec 24); a 422 names the field. */
export function putSettings(overrides: Overrides, clientId: string): Promise<void> {
  return write('PUT', `/api/settings?client_id=${encodeURIComponent(clientId)}`, overrides)
}

/** The watchlist's symbols, in order. */
export function fetchWatchlist(): Promise<string[]> {
  return get('/api/watchlist')
}

/** Save a change to the watchlist: a symbol added at the end, removed or moved. */
export function saveWatchlistChange(change: WatchlistChange): Promise<void> {
  const path = `/api/watchlist/${encodeURIComponent(change.symbol)}`
  if (change.type === 'move') return write('PUT', `${path}?position=${change.position}`)
  return write(change.type === 'add' ? 'PUT' : 'DELETE', path)
}

// A POST (or DELETE, with no body) that answers JSON; a refusal is an ApiError with the reason
async function post<T>(path: string, body: unknown, method: 'POST' | 'PUT' | 'DELETE' = 'POST'): Promise<T> {
  const response = await fetch(path, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!response.ok) {
    const answer = await response.json().catch(() => null)
    const detail = answer?.error ?? (Array.isArray(answer?.detail) ? 'Invalid order' : null)
    throw new ApiError(response.status, detail ?? response.statusText, null, false, answer?.sent === true)
  }
  return response.json()
}

/** What an Open would send, or why it's refused; sends nothing (spec 25). */
export function previewOpen(request: OpenRequest): Promise<OpenPreview> {
  return post('/api/orders/preview', request)
}

/** The contracts a Buy Call / Buy Put lets one choose from: none in `auto` (spec 25, ticket 05). */
export function fetchChain(request: OpenRequest): Promise<Chain> {
  return post('/api/orders/chain', request)
}

/** Place an Open with its Bracket; resolves once IB has taken it. */
export function placeOpen(request: OpenRequest): Promise<OpenPreview & { order_id: number }> {
  return post('/api/orders', request)
}

/** The tickers whose symbol or name matches what's typed, as IB finds them, that can be profiled. */
export function fetchSearch(query: string): Promise<SearchMatch[]> {
  return get(`/api/search?q=${encodeURIComponent(query)}`)
}

/** What BE Stop or BE Trail would do to a holding now; sends nothing (spec 35). */
export function fetchBreakEven(kind: 'stop' | 'trail', id: number): Promise<BreakEvenPreview> {
  return get(`/api/break-even-${kind}/${id}`)
}

/**
 * BE Stop or BE Trail a holding (spec 35, ADR 0009). `quantity` is the signed
 * holding the dialog confirmed; the backend refuses (a 409 with its reason) if
 * it has changed. Resolves with what was done, its `notice` included.
 */
export function breakEven(
  kind: 'stop' | 'trail',
  id: number,
  quantity: number,
): Promise<{ action: string; quantity: number; notice: string }> {
  return post(`/api/break-even-${kind}/${id}`, { quantity })
}

/** What a protective order would do to a holding now; sends nothing (spec 37). */
export function fetchProtect(id: number, kind: string, price: number): Promise<ProtectPreview> {
  return get(`/api/protect/${id}?kind=${kind}&price=${price}`)
}

/**
 * Place a stop, a take profit or a trailing stop for the whole holding `id`
 * (spec 37, ADR 0010). `quantity` is the signed holding the chart showed; the
 * backend refuses (a 409 with its reason) if it has changed, the price is on
 * the wrong side of the market, or IB doesn't take it. Resolves with what was
 * done, its `notice` included.
 */
export function protect(id: number, request: ProtectRequest): Promise<ProtectResult> {
  return post(`/api/protect/${id}`, request)
}

/** What placing a Managed Trail would do to a holding now; sends nothing (spec 74). */
export function fetchTrail(id: number, { source, price, mode, value, start_price }: TrailRequest): Promise<TrailPreview> {
  const typed = (value === null ? '' : `&value=${value}`) + (start_price === null ? '' : `&start_price=${start_price}`)
  return get(`/api/trail/${id}?source=${source}&price=${price}&mode=${encodeURIComponent(mode)}${typed}`)
}

/**
 * Place a stop for the holding `id` that the backend then moves behind the
 * price (spec 74, ADR 0034). Refused (a 409 with its reason) as `protect` is.
 */
export function placeTrail(id: number, request: TrailRequest): Promise<{ notice: string }> {
  return post(`/api/trail/${id}`, request)
}

/** Change how a holding's trail trails, or the price it starts at (spec 74); resolves with them as taken. */
export function editTrail(id: number, edit: TrailEdit): Promise<{ start_price: number | null }> {
  return post(`/api/trail/${id}`, edit, 'PUT')
}

/** The trail's stop stays where it is until it is resumed. */
export function pauseTrail(id: number): Promise<unknown> {
  return post(`/api/trail/${id}/pause`, undefined)
}

/** Turn a Managed Trail into IB's `TRAIL` (spec 74); `quantity` is the signed holding shown. */
export function handTrailToIb(id: number, quantity: number): Promise<{ notice: string }> {
  return post(`/api/trail/${id}/hand-to-ib`, { quantity })
}

export function resumeTrail(id: number): Promise<unknown> {
  return post(`/api/trail/${id}/resume`, undefined)
}

/** What a holding's pending Bracket starts from; sends nothing (specs 45 and 55). */
export function fetchBracket(id: number): Promise<BracketPreview> {
  return get(`/api/bracket/${id}`)
}

/**
 * Put a stop and a take profit on the whole holding `id` (spec 45, ADR 0015);
 * a leg left null is not placed. `quantity` is the signed holding the dialog
 * showed; the backend refuses (a 409 with its reason) if it has changed, a
 * price is on the wrong side of the market, or IB doesn't take it.
 */
export function placeBracket(
  id: number,
  request: { stop: number | null; take_profit: number | null; quantity: number },
): Promise<{ quantity: number; order_ids: number[]; notice: string }> {
  return post(`/api/bracket/${id}`, request)
}

// What every answer of the companion has: the price it was judged at, whether
// that was over a minute old, and what has been spent
type CompanionAnswer = { price: number | null; stale: boolean; status: CompanionStatus }

/** What the companion recommends of a ticker's briefing (spec 57). */
export function analyzeBriefing(briefing: Briefing): Promise<CompanionAnswer & { recommendations: Recorded[] }> {
  return post('/api/companion/analyze', briefing)
}

/** What happened to a ticker: judged if the backend's limits allow, else retry_in says when to ask again. */
export function wakeCompanion(
  briefing: Briefing,
  wakes: Wake[],
): Promise<CompanionAnswer & { recommendations: Recorded[]; retry_in: number | null; paused: string | null }> {
  return post('/api/companion/wake', { briefing, wakes })
}

export function askCompanion(
  briefing: Briefing,
  question: string,
  earlier: { question: string; answer: string }[],
): Promise<CompanionAnswer & { answer: string }> {
  return post('/api/companion/ask', { briefing, question, earlier })
}

export function premarketBrief(briefing: Briefing): Promise<CompanionAnswer & { answer: string }> {
  return post('/api/companion/premarket', briefing)
}

/** The day's recommendations, with what the price did since as far as known. */
export function fetchJournal(): Promise<JournalRow[]> {
  return get('/api/companion/journal')
}

/** The day's calls, with a recommendation or without (spec 70). */
export function fetchCalls(): Promise<CompanionCall[]> {
  return get('/api/companion/calls')
}

export function markRecommendation(id: number, useful: boolean | null): Promise<void> {
  return write('PUT', `/api/companion/journal/${id}`, { useful })
}

export function fetchCompanionStatus(): Promise<CompanionStatus> {
  return get('/api/companion/status')
}
