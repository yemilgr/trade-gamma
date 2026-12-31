// The kept state (ADR 0013, spec 40): what the page remembers of the user,
// kept in the backend and held here in memory. The modules read and write it
// synchronously (`prefs.get`, `prefs.set`), as they did `localStorage`; a
// write is on screen at once and goes to the backend once the changes of its
// key pause, and the other pages' changes are heard over /ws.

import { fetchKeptState, forgetKeptState, keepState, refusedForGood } from './api.ts'

// The keys the backend keeps, with the module that owns each
export const KEPT_KEYS = [
  'settings', // settings.ts: the overrides
  'theme', // theme.ts
  'theme-pair', // theme.ts: the light and the dark theme of the top bar's button
  'font', // font.ts: the app's font
  'layout', // layout.ts
  'liquidity-layers', // layers.ts
  'gex-layers', // gexLayers.ts
  'indicators', // indicatorLayers.ts
  'interval', // interval.ts
  'recents', // recents.ts
  'toasts', // toasts.ts
  'account', // account.ts: the drawer
  'position-tabs', // positionTabs.ts: the tabs the holdings are sorted into
  'watchlist', // watchlist.ts: the sidebar
  'logs', // logs.ts: the backend logs' panel
  'drawing-styles', // drawingStyles.ts: the last style of each kind of drawing
  'trail', // trail.ts: the armed trail's panel
  'bracket', // bracket.ts: the last distances of a Bracket's stop and take profit
  'chart-colors', // chartColors.ts: the candle and background colors each theme overrides
  'alerts', // alerts.ts: the Alerts menu's switches
  'companion', // companion.ts: whether its panel is open, its width and the voice that reads its cards
  'internals', // mis.ts: the market of the Market Internals Score and whether its components have lines
  'pnl-flash', // pnlFlash.ts: whether a holding's row and charts flash at steps of its P&L, and the steps
  'journal', // journalCalendar.ts: the trading journal's view last used, and its performance curve's unit and indexes
] as const

export type KeptKey = (typeof KEPT_KEYS)[number]

/** Whether the key is one the backend keeps. */
export function isKeptKey(key: string): key is KeptKey {
  return (KEPT_KEYS as readonly string[]).includes(key)
}

// Milliseconds a key's writes wait for the next one before they're sent
export const WRITE_DELAY_MS = 500

/** This page among the ones open: the backend doesn't tell it of its own writes. */
export const CLIENT_ID = crypto.randomUUID()

// What the backend does for the kept state, and the clock the writes wait on
export type Deps = {
  fetchAll: () => Promise<Record<string, unknown>>
  // value undefined: forget the key
  write: (key: KeptKey, value: unknown) => Promise<void>
  setTimer: (run: () => void, ms: number) => unknown
  clearTimer: (timer: unknown) => void
}

export const realDeps: Deps = {
  fetchAll: fetchKeptState,
  write: (key, value) =>
    value === undefined ? forgetKeptState(key, CLIENT_ID) : keepState(key, value, CLIENT_ID),
  setTimer: (run, ms) => setTimeout(run, ms),
  clearTimer: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
}

/** Whether two kept values are the same JSON: what the backend would hold either way. */
function same(a: unknown, b: unknown): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b)
}

export class KeptState {
  private cache = new Map<KeptKey, unknown>()
  // The keys whose value the backend hasn't been sent, in the order they changed
  private dirty = new Set<KeptKey>()
  private timers = new Map<KeptKey, unknown>()
  // How many times each key changed here: a write that finds it moved on sent an old value
  private versions = new Map<KeptKey, number>()
  private listeners = new Set<() => void>()
  private remoteListeners = new Set<(key: KeptKey) => void>()
  private sending: Promise<void> | null = null
  private failing = false
  private offline = false
  private readonly deps: Deps

  constructor(deps: Deps) {
    this.deps = deps
  }

  /** The value kept under the key, undefined if none. */
  get(key: KeptKey): unknown {
    return this.cache.get(key)
  }

  /** Everything held, by key. */
  entries(): Record<string, unknown> {
    return Object.fromEntries(this.cache)
  }

  /** Keeps the value under the key: seen at once, sent once the key's changes pause. */
  set(key: KeptKey, value: unknown) {
    if (value === undefined) return this.remove(key)
    // The value held already (a page saving back what another sent): nothing to keep, and no echo between pages
    if (this.cache.has(key) && same(this.cache.get(key), value)) return
    this.cache.set(key, value)
    this.changed(key)
  }

  /**
   * Lays in the cache a value the backend holds already (it took it by a
   * route of its own, as the settings' PUT): nothing is sent, and what
   * waited for the key is dropped, the value replacing it.
   */
  adopt(key: KeptKey, value: unknown) {
    this.cache.set(key, value)
    this.dirty.delete(key)
    const timer = this.timers.get(key)
    if (timer !== undefined) this.deps.clearTimer(timer)
    this.timers.delete(key)
    this.versions.set(key, (this.versions.get(key) ?? 0) + 1)
    if (this.dirty.size === 0) this.failing = false
    this.notify()
  }

  /** Forgets the key. */
  remove(key: KeptKey) {
    if (!this.cache.has(key)) return
    this.cache.delete(key)
    this.changed(key)
  }

  private changed(key: KeptKey) {
    this.notify()
    if (this.offline) return
    this.dirty.add(key)
    this.versions.set(key, (this.versions.get(key) ?? 0) + 1)
    const timer = this.timers.get(key)
    if (timer !== undefined) this.deps.clearTimer(timer)
    this.timers.set(
      key,
      this.deps.setTimer(() => {
        this.timers.delete(key)
        void this.flush()
      }, WRITE_DELAY_MS),
    )
  }

  /** Whether a change waits to be saved because the backend didn't take it. */
  get unsaved(): boolean {
    return this.failing
  }

  /** Whether a change of this key waits to be sent. */
  isWaiting(key: KeptKey): boolean {
    return this.dirty.has(key)
  }

  /** Whether any change waits to be sent. */
  get waiting(): boolean {
    return this.dirty.size > 0
  }

  /** Calls the listener after each change of the kept state or of `unsaved`; returns how to stop. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /**
   * Calls the listener with the key of each change that didn't come from this
   * page (another page's, or what a refresh read); returns how to stop. Where
   * a module's state is laid again from what's kept.
   */
  subscribeRemote(listener: (key: KeptKey) => void): () => void {
    this.remoteListeners.add(listener)
    return () => this.remoteListeners.delete(listener)
  }

  private notifyRemote(keys: KeptKey[]) {
    for (const key of keys) for (const listener of [...this.remoteListeners]) listener(key)
  }

  private notify() {
    for (const listener of [...this.listeners]) listener()
  }

  /**
   * Fills the cache with everything the backend keeps. Throws if it can't be
   * asked. What waits to be sent isn't overwritten: it is newer.
   */
  async load() {
    this.merge(await this.deps.fetchAll())
  }

  private merge(kept: Record<string, unknown>) {
    const changed: KeptKey[] = []
    for (const key of KEPT_KEYS) {
      if (this.dirty.has(key)) continue
      if (key in kept) {
        if (!this.cache.has(key) || !same(this.cache.get(key), kept[key])) changed.push(key)
        this.cache.set(key, kept[key])
      } else if (this.cache.delete(key)) {
        changed.push(key)
      }
    }
    this.notify()
    this.notifyRemote(changed)
  }

  /** Another page's change, heard over /ws: laid in the cache unless this page has a newer one waiting. */
  hear(key: string, value: unknown) {
    if (!isKeptKey(key) || this.dirty.has(key)) return
    if (value === null || value === undefined) {
      if (!this.cache.delete(key)) return
    } else {
      if (this.cache.has(key) && same(this.cache.get(key), value)) return
      this.cache.set(key, value)
    }
    this.notify()
    this.notifyRemote([key])
  }

  /**
   * Sends what waits, a key at a time, in the order it changed; a change made
   * meanwhile goes after. A key the backend refuses for good is dropped; any
   * other failure leaves it waiting, until flushed again (`unsaved`).
   */
  flush(): Promise<void> {
    this.sending ??= this.run().finally(() => {
      this.sending = null
    })
    return this.sending
  }

  private async run() {
    let failing = false
    try {
      while (this.dirty.size > 0) {
        const [key] = this.dirty
        const timer = this.timers.get(key)
        if (timer !== undefined) {
          this.deps.clearTimer(timer)
          this.timers.delete(key)
        }
        // Sent as it is now, and not marked sent if it changes meanwhile
        const version = this.versions.get(key)
        const sent = this.cache.get(key)
        try {
          await this.deps.write(key, sent)
        } catch (error) {
          if (!refusedForGood(error)) {
            failing = true
            return
          }
        }
        if (this.versions.get(key) === version) this.dirty.delete(key)
        // else it changed while sending: it's still dirty, and its timer sends it
      }
    } finally {
      if (this.failing !== failing) {
        this.failing = failing
        this.notify()
      }
    }
  }

  /**
   * The backend is back (the socket reopened): what it kept in the meantime
   * is read again, except what waits here, and what waits is sent.
   */
  async refresh() {
    try {
      await this.load()
    } catch {
      return
    }
    if (this.dirty.size > 0) await this.flush()
  }

  /** For tests: the cache is this, and nothing is ever sent. */
  seed(kept: Partial<Record<KeptKey, unknown>>) {
    this.offline = true
    this.cache = new Map(Object.entries(kept) as [KeptKey, unknown][])
    this.dirty.clear()
    this.versions.clear()
    for (const timer of this.timers.values()) this.deps.clearTimer(timer)
    this.timers.clear()
    this.failing = false
  }
}

export const prefs = new KeptState(realDeps)

// For useSyncExternalStore: the same function on each render, or it subscribes again each time
export const subscribePrefs = (listener: () => void) => prefs.subscribe(listener)
export const isPrefsUnsaved = () => prefs.unsaved
// Whether the settings' set waits to be taken by the backend
export const areSettingsUnapplied = () => prefs.unsaved && prefs.isWaiting('settings')
export const subscribeRemotePrefs = (listener: (key: KeptKey) => void) => prefs.subscribeRemote(listener)
