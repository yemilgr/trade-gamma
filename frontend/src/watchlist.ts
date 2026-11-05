// The watchlist's model (spec 23, ADR 0004): the sidebar's width and state
// kept in this browser, and what of the list is still to be saved in the
// backend, which keeps the list itself

import { reasonOf } from './api.ts'
import { refusedForGood } from './drawingsSync.ts'

// The least the sidebar is wide, and the most of the window
export const MIN_SIDEBAR_WIDTH = 180
const MAX_SIDEBAR_SHARE = 0.4

/** The sidebar's state: whether it's open and how wide it is when it is. */
export type SidebarState = { open: boolean; width: number }

export const DEFAULT_SIDEBAR: SidebarState = { open: false, width: 260 }

/**
 * A width as the sidebar can be: whole pixels, at least the least and at
 * most 40 % of the window (the charts keep the rest).
 */
export function clampSidebarWidth(width: number, windowWidth: number): number {
  const most = Math.floor(windowWidth * MAX_SIDEBAR_SHARE)
  return Math.max(MIN_SIDEBAR_WIDTH, Math.min(Math.round(width), most))
}

// Where this browser keeps it
const KEY = 'trade-gamma.watchlist'

/** Value read as the sidebar's state, a field it hasn't a valid value for as at first. */
export function sidebarOf(value: unknown): SidebarState {
  const kept = value && typeof value === 'object' ? (value as Record<string, unknown>) : null
  const width = kept?.width
  return {
    open: kept?.open === true,
    width:
      typeof width === 'number' && Number.isFinite(width) && width > 0 ? width : DEFAULT_SIDEBAR.width,
  }
}

/** The state this browser kept: closed at its default width if it keeps nothing. */
export function loadSidebar(): SidebarState {
  let parsed: unknown = null
  try {
    parsed = JSON.parse(localStorage.getItem(KEY) ?? 'null')
  } catch {
    // Unreadable: start as at first
  }
  return sidebarOf(parsed)
}

/** Keeps the state in this browser, if it lets it be kept. */
export function saveSidebar(state: SidebarState) {
  try {
    localStorage.setItem(KEY, JSON.stringify(state))
  } catch {
    // Not kept: the next page load starts as at first
  }
}

/** Symbols the watchlist holds at most (the backend's too). */
export const MAX_WATCHLIST = 30

/** What adding a symbol does: `add` it, ignore a `duplicate`, or refuse it as the list is `full`. */
export function addOutcome(symbols: readonly string[], symbol: string): 'add' | 'duplicate' | 'full' {
  if (symbols.includes(symbol.trim().toUpperCase())) return 'duplicate'
  return symbols.length >= MAX_WATCHLIST ? 'full' : 'add'
}

/** The symbol one step from the selected one (down is 1), stopping at the ends; with none selected, the first going down or the last going up. */
export function moveSelection(
  symbols: readonly string[],
  selected: string | null,
  step: 1 | -1,
): string | null {
  if (symbols.length === 0) return null
  const at = selected === null ? -1 : symbols.indexOf(selected)
  if (at < 0) return step === 1 ? symbols[0] : symbols[symbols.length - 1]
  return symbols[Math.max(0, Math.min(symbols.length - 1, at + step))]
}

/** The row selected once one is removed: the next, else the one before, else none. */
export function selectionAfterRemoval(symbols: readonly string[], removed: string): string | null {
  const at = symbols.indexOf(removed)
  if (at < 0) return null
  return symbols[at + 1] ?? symbols[at - 1] ?? null
}

// A change to the list: a symbol added at the end, removed, or moved to a position
export type WatchlistChange =
  | { type: 'add'; symbol: string }
  | { type: 'remove'; symbol: string }
  | { type: 'move'; symbol: string; position: number }

/** The list with the symbol at the position (clamped to the list), the rest in their order; as it is if it's not there. */
export function moveSymbol(symbols: readonly string[], symbol: string, position: number): string[] {
  if (!symbols.includes(symbol)) return [...symbols]
  const rest = symbols.filter((other) => other !== symbol)
  rest.splice(Math.max(0, Math.min(position, rest.length)), 0, symbol)
  return rest
}

/**
 * The position a row takes when dropped at a gap: gap k is before row k
 * (0 to the row count), and the dragged row's own place doesn't count.
 */
export function dropPosition(from: number, gap: number): number {
  return gap > from ? gap - 1 : gap
}

/** What's on screen once a flush has refused some adds: those symbols are off it, whatever the reload says. */
export function withoutRefusedAdds(shown: readonly string[], flush: WatchlistFlush): string[] {
  return shown.filter((symbol) => !flush.refusedAdds.includes(symbol))
}

/** The changes waiting with one more: of each symbol only its last. */
export function enqueue(pending: readonly WatchlistChange[], change: WatchlistChange): WatchlistChange[] {
  return [...pending.filter((waiting) => waiting.symbol !== change.symbol), change]
}

/** The changes still waiting once one sent is saved (by identity: a later one of the symbol waits). */
export function settle(pending: readonly WatchlistChange[], saved: WatchlistChange): WatchlistChange[] {
  return pending.filter((change) => change !== saved)
}

/** The list as the backend sent it with what still waits laid over: what's on screen. */
export function withPending(saved: readonly string[], pending: readonly WatchlistChange[]): string[] {
  let symbols = [...saved]
  for (const change of pending) {
    if (change.type === 'remove') symbols = symbols.filter((symbol) => symbol !== change.symbol)
    else if (change.type === 'move') {
      symbols = symbols.includes(change.symbol)
        ? moveSymbol(symbols, change.symbol, change.position)
        : moveSymbol([...symbols, change.symbol], change.symbol, change.position)
    } else if (addOutcome(symbols, change.symbol) === 'add') symbols = [...symbols, change.symbol]
  }
  return symbols
}

// How a flush went: whether something still waits (the backend down or
// failing), and the symbols a change was refused for good of, dropped, and those of them
// that were adds: not on the list, so off the screen at once
export type WatchlistFlush = { unsaved: boolean; refused: string[]; refusedAdds: string[] }

/** The changes waiting to be saved, sent one at a time in order, like the drawings'. */
export class WatchlistQueue {
  private pending: WatchlistChange[] = []
  private sending = false
  private answered = 0
  private refusal: string | null = null
  private readonly send: (change: WatchlistChange) => Promise<void>
  private readonly fetch: () => Promise<string[]>

  constructor(send: (change: WatchlistChange) => Promise<void>, fetch: () => Promise<string[]>) {
    this.send = send
    this.fetch = fetch
  }

  /** The changes waiting, in the order they'll be sent. */
  get waiting(): readonly WatchlistChange[] {
    return this.pending
  }

  /** The reason the backend last refused a change, in its words (an unknown ticker's), else null. */
  get lastRefusal(): string | null {
    return this.refusal
  }

  /** One more change to save, and what waits sent: flush's. */
  add(change: WatchlistChange): Promise<WatchlistFlush | null> {
    this.pending = enqueue(this.pending, change)
    return this.flush()
  }

  /**
   * Send what waits, in order; one the backend refuses for good is dropped
   * and the rest go on, any other failure leaves it all waiting. Null if a
   * flush is already sending: that one says how it went.
   */
  async flush(): Promise<WatchlistFlush | null> {
    if (this.sending) return null
    this.sending = true
    const refused: string[] = []
    const refusedAdds: string[] = []
    try {
      while (this.pending.length > 0) {
        const change = this.pending[0]
        try {
          await this.send(change)
        } catch (error) {
          if (!refusedForGood(error)) return { unsaved: true, refused, refusedAdds }
          refused.push(change.symbol)
          if (change.type === 'add') refusedAdds.push(change.symbol)
          this.refusal = reasonOf(error)
        }
        this.pending = settle(this.pending, change)
        this.answered += 1
      }
      return { unsaved: false, refused, refusedAdds }
    } finally {
      this.sending = false
    }
  }

  /** The list as the backend has it with what waits laid over; asked again if a change was answered meanwhile. */
  async load(): Promise<string[]> {
    for (;;) {
      const before = this.answered
      const saved = await this.fetch()
      if (this.answered === before) return withPending(saved, this.pending)
    }
  }
}
