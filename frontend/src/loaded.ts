// The tickers whose GEX or liquidity the user loaded (spec 26), and the
// buttons that load them. Pure.

import { INDICES } from './launcher.ts'

export type LoadKind = 'gex' | 'liquidity'

// What the backend says: the tickers loaded, and those it records always
export type LoadedMessage = {
  type: 'loaded'
  gex: string[]
  liquidity: string[]
  recorded_gex: string[]
  recorded_liquidity: string[]
}

export type LoadedState = Omit<LoadedMessage, 'type'>

export const NOTHING_LOADED: LoadedState = {
  gex: [],
  liquidity: [],
  recorded_gex: [],
  recorded_liquidity: [],
}

export function loadedOf(message: LoadedMessage): LoadedState {
  return {
    gex: message.gex,
    liquidity: message.liquidity,
    recorded_gex: message.recorded_gex,
    recorded_liquidity: message.recorded_liquidity,
  }
}

export const WATCH_LOADED_MESSAGE = JSON.stringify({ type: 'watch_loaded' })

function recordedOf(state: LoadedState, kind: LoadKind): string[] {
  return kind === 'gex' ? state.recorded_gex : state.recorded_liquidity
}

function loadedBy(state: LoadedState, kind: LoadKind): string[] {
  return kind === 'gex' ? state.gex : state.liquidity
}

export function isRecorded(state: LoadedState, symbol: string, kind: LoadKind): boolean {
  return recordedOf(state, kind).includes(symbol)
}

/** Whether symbol's kind is loaded, by the user or because it's recorded. */
export function isLoaded(state: LoadedState, symbol: string, kind: LoadKind): boolean {
  return isRecorded(state, symbol, kind) || loadedBy(state, kind).includes(symbol)
}

/**
 * A live profile from before the latest session, of a ticker whose GEX isn't
 * loaded: the backend serves the latest recording, of any date, and its
 * levels are old news.
 */
export function isStaleProfile(
  profile: { session_date: string },
  latestSession: string,
  state: LoadedState,
  symbol: string,
): boolean {
  return profile.session_date < latestSession && !isLoaded(state, symbol, 'gex')
}

/** An index has trades and book to take? No. */
export function hasLiquidity(symbol: string): boolean {
  return !(symbol in INDICES)
}

// What a button shows and does
export type LoadButton = {
  kind: LoadKind
  label: string
  title: string
  on: boolean
  // A recorded ticker can't be let go of from here
  locked: boolean
}

const NAMES: Record<LoadKind, string> = { gex: 'GEX', liquidity: 'liquidity' }
const TITLES: Record<LoadKind, string> = { gex: 'GEX', liquidity: 'Liquidity' }

/**
 * The button that loads symbol's kind: "Load GEX", "GEX on" once loaded
 * ("Loading…" until the first profile is in), locked if it's recorded. Its
 * tooltip lists the tickers loaded.
 */
export function loadButton(
  state: LoadedState,
  symbol: string,
  kind: LoadKind,
  loading: boolean,
): LoadButton {
  const name = NAMES[kind]
  const locked = isRecorded(state, symbol, kind)
  const on = isLoaded(state, symbol, kind)
  const all = [...new Set([...recordedOf(state, kind), ...loadedBy(state, kind)])]
  const count = `${all.length} ticker${all.length === 1 ? '' : 's'} loaded${all.length ? `: ${all.join(', ')}` : ''}`
  const action = locked
    ? 'Recorded ticker: always loaded'
    : on
      ? `Stop loading ${symbol}'s ${name}`
      : `Load ${symbol}'s ${name} from IB`
  return {
    kind,
    label: on ? (loading ? 'Loading…' : `${TITLES[kind]} on`) : `Load ${name}`,
    title: `${action} · ${count}`,
    on,
    locked,
  }
}
