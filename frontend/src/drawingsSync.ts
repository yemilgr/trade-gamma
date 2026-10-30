// What of the drawings is still to be saved in the backend (spec 15), pure:
// each change is on screen at once and waits here until the backend has it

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
