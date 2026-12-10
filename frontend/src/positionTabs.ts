// The tabs the holdings are sorted into (spec 54, ADR 0021): General, which is
// always there, and the user's own. A holding is on the tab it was moved to,
// by its contract's id, else on General; what's assigned is never pruned by
// what the account holds, so a holding closed and opened again is back on its
// tab, and an account not yet heard loses nothing.

import { prefs } from './prefs.ts'
import type { PositionRow } from './types.ts'

export const GENERAL = 'general'

export const MAX_TAB_NAME = 24

export type PositionTab = { id: string; name: string }

export type PositionTabs = {
  generalName: string
  // The user's own, in the order they were made
  tabs: PositionTab[]
  // The tab shown: GENERAL or one of tabs
  active: string
  // contract id -> tab id; a contract not here is on General
  assigned: Record<string, string>
}

export const DEFAULT_POSITION_TABS: PositionTabs = {
  generalName: 'General',
  tabs: [],
  active: GENERAL,
  assigned: {},
}

// A name as it's kept; null if there's nothing of it
function nameOf(value: unknown): string | null {
  if (typeof value !== 'string') return null
  return value.trim().slice(0, MAX_TAB_NAME).trim() || null
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}

/** Every tab as it's shown: General first. */
export function allTabs(state: PositionTabs): PositionTab[] {
  return [{ id: GENERAL, name: state.generalName }, ...state.tabs]
}

/** Value read as the tabs' state, whatever isn't valid in it left out. */
export function positionTabsOf(value: unknown): PositionTabs {
  const kept = record(value)
  const ids = new Set([GENERAL])
  const tabs: PositionTab[] = []
  for (const item of Array.isArray(kept.tabs) ? kept.tabs : []) {
    const { id, name } = record(item)
    const named = nameOf(name)
    if (typeof id !== 'string' || !id || ids.has(id) || named === null) continue
    ids.add(id)
    tabs.push({ id, name: named })
  }
  const assigned: Record<string, string> = {}
  for (const [conId, tab] of Object.entries(record(kept.assigned))) {
    if (typeof tab === 'string' && tab !== GENERAL && ids.has(tab)) assigned[conId] = tab
  }
  return {
    generalName: nameOf(kept.generalName) ?? DEFAULT_POSITION_TABS.generalName,
    tabs,
    active: typeof kept.active === 'string' && ids.has(kept.active) ? kept.active : GENERAL,
    assigned,
  }
}

/** The tab a holding is on. */
export function tabOf(state: PositionTabs, conId: number): string {
  return state.assigned[conId] ?? GENERAL
}

/** The holdings on a tab, in the order given. */
export function positionsIn(positions: PositionRow[], state: PositionTabs, tab: string): PositionRow[] {
  return positions.filter((row) => tabOf(state, row.id) === tab)
}

/** The state with a new tab, shown, named "Tab N" with the first N not taken. */
export function addTab(state: PositionTabs, id: string): PositionTabs {
  const taken = new Set(allTabs(state).map((tab) => tab.name))
  let n = 2
  while (taken.has(`Tab ${n}`)) n += 1
  return { ...state, tabs: [...state.tabs, { id, name: `Tab ${n}` }], active: id }
}

/** The tab named anew; with nothing typed it keeps the name it had. */
export function renameTab(state: PositionTabs, id: string, typed: string): PositionTabs {
  const name = nameOf(typed)
  if (name === null) return state
  if (id === GENERAL) return { ...state, generalName: name }
  return { ...state, tabs: state.tabs.map((tab) => (tab.id === id ? { ...tab, name } : tab)) }
}

/** The tab gone, its holdings back on General (never General itself). */
export function closeTab(state: PositionTabs, id: string): PositionTabs {
  if (!state.tabs.some((tab) => tab.id === id)) return state
  return {
    ...state,
    tabs: state.tabs.filter((tab) => tab.id !== id),
    active: state.active === id ? GENERAL : state.active,
    assigned: Object.fromEntries(Object.entries(state.assigned).filter(([, tab]) => tab !== id)),
  }
}

/** The holding on another tab; a tab that isn't there changes nothing. */
export function movePosition(state: PositionTabs, conId: number, tab: string): PositionTabs {
  if (tab === tabOf(state, conId) || !allTabs(state).some((one) => one.id === tab)) return state
  const assigned = { ...state.assigned }
  if (tab === GENERAL) delete assigned[conId]
  else assigned[conId] = tab
  return { ...state, assigned }
}

export function selectTab(state: PositionTabs, id: string): PositionTabs {
  return state.active === id || !allTabs(state).some((tab) => tab.id === id) ? state : { ...state, active: id }
}

// The kept state's key (ADR 0013)
const KEY = 'position-tabs'

/** The tabs kept: General alone if it keeps nothing. */
export function loadPositionTabs(): PositionTabs {
  return positionTabsOf(prefs.get(KEY))
}

/** Keeps the tabs. */
export function savePositionTabs(state: PositionTabs) {
  prefs.set(KEY, state)
}
