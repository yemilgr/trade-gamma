// What of the drawings is still to be saved in the backend (spec 15): each
// change is on screen at once and waits here until the backend has it. The
// queue is given how to send a change and load a ticker's drawings, so it
// asks nothing itself

import { ApiError } from './api.ts'
import type { Drawing } from './drawings.ts'

// A change to a ticker's drawings: one made or replaced, one deleted, or
// all of them deleted
export type Change =
  | { type: 'put'; symbol: string; drawing: Drawing }
  | { type: 'delete'; symbol: string; id: string }
  | { type: 'clear'; symbol: string }

/** Whether a change is of this drawing of this ticker. */
function isOf(change: Change, symbol: string, id: string): boolean {
  if (change.symbol !== symbol) return false
  if (change.type === 'put') return change.drawing.id === id
  return change.type === 'delete' && change.id === id
}

/**
 * The changes waiting, in the order to send them, with one more: of each
 * drawing only its last (a save or a delete); and deleting all of a
 * ticker's drops whatever of it was waiting.
 */
export function enqueue(pending: readonly Change[], change: Change): Change[] {
  const kept = pending.filter((waiting) => {
    if (change.type === 'clear') return waiting.symbol !== change.symbol
    const id = change.type === 'put' ? change.drawing.id : change.id
    return !isOf(waiting, change.symbol, id)
  })
  return [...kept, change]
}

/**
 * The changes still waiting once the backend has saved one sent: a later
 * change of the same drawing, which took its place, still waits.
 */
export function settle(pending: readonly Change[], saved: Change): Change[] {
  return pending.filter((change) => change !== saved)
}

/**
 * A ticker's drawings as the backend sent them, with what still waits to
 * be saved of them laid over, in order: what's on screen.
 */
export function withPending(
  saved: readonly Drawing[],
  pending: readonly Change[],
  symbol: string,
): Drawing[] {
  let drawings = [...saved]
  for (const change of pending) {
    if (change.symbol !== symbol) continue
    if (change.type === 'clear') {
      drawings = []
    } else if (change.type === 'delete') {
      drawings = drawings.filter((drawing) => drawing.id !== change.id)
    } else {
      const { drawing } = change
      const at = drawings.findIndex((other) => other.id === drawing.id)
      drawings = at < 0 ? [...drawings, drawing] : drawings.with(at, drawing)
    }
  }
  return drawings
}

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

// How a flush went: whether something still waits (the backend down or
// failing), and the tickers a change was refused for good of, dropped
export type FlushResult = { unsaved: boolean; refused: string[] }

/**
 * The changes waiting to be saved, sent one at a time in order, and the
 * drawings loaded with them laid over.
 */
export class DrawingsQueue {
  private pending: Change[] = []
  private sending = false
  // How many changes of each ticker the backend has answered, saved or
  // refused: a GET sent before one may not have it
  private answered = new Map<string, number>()
  private readonly send: (change: Change) => Promise<void>
  private readonly fetch: (symbol: string) => Promise<Drawing[]>

  constructor(send: (change: Change) => Promise<void>, fetch: (symbol: string) => Promise<Drawing[]>) {
    this.send = send
    this.fetch = fetch
  }

  /** The changes waiting, in the order they'll be sent. */
  get waiting(): readonly Change[] {
    return this.pending
  }

  /** One more change to save, and what waits sent: flush's. */
  add(change: Change): Promise<FlushResult | null> {
    this.pending = enqueue(this.pending, change)
    return this.flush()
  }

  /**
   * Send what waits, in order, one at a time; a change added meanwhile goes
   * after. One the backend refuses for good is dropped, the rest go on; any
   * other failure leaves it all waiting, until flushed again. Null if a
   * flush is already sending: that one says how it went.
   */
  async flush(): Promise<FlushResult | null> {
    if (this.sending) return null
    this.sending = true
    const refused = new Set<string>()
    try {
      while (this.pending.length > 0) {
        const change = this.pending[0]
        try {
          await this.send(change)
        } catch (error) {
          if (!refusedForGood(error)) return { unsaved: true, refused: [...refused] }
          refused.add(change.symbol)
        }
        this.pending = settle(this.pending, change)
        this.answered.set(change.symbol, (this.answered.get(change.symbol) ?? 0) + 1)
      }
      return { unsaved: false, refused: [...refused] }
    } finally {
      this.sending = false
    }
  }

  /**
   * A ticker's drawings as the backend has them, with what still waits laid
   * over: what's on screen. Asked again if a change of the ticker was saved
   * or refused while it was being answered, which the answer may predate.
   */
  async load(symbol: string): Promise<Drawing[]> {
    for (;;) {
      const before = this.answered.get(symbol)
      const saved = await this.fetch(symbol)
      if (this.answered.get(symbol) === before) return withPending(saved, this.pending, symbol)
    }
  }
}
