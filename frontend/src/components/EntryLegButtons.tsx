import type { PointerEvent } from 'react'
import type { LegKind } from '../bracket.ts'
import type { PendingBracket } from '../pendingBracket.ts'
import type { PositionRow } from '../types.ts'

/** The entry line's TP and SL of the holding a chart shows, and what hears them. */
export type EntryLegsOnChart = {
  position: PositionRow
  name: string
  // The legs to offer: those it has no order for, nor pending
  kinds: readonly LegKind[]
  // What is drawn while one is dragged to a price, null with nothing to draw
  dragged: (kind: LegKind, raw: number) => PendingBracket | null
  // `raw`: where it was dropped; none for a click
  onAdd: (kind: LegKind, raw?: number) => void
}

// The take profit first, each always in its own place: a button that goes
// leaves its room, so a second click doesn't land on another
const BUTTONS = [
  { kind: 'take_profit', text: 'TP', name: 'take profit' },
  { kind: 'stop', text: 'SL', name: 'stop' },
] as const

const HEIGHT = 20

/**
 * TP and SL on the entry line (spec 55): a click adds the leg at the distance
 * kept, a drag leaves it where it is dropped (the chart follows the pointer
 * from `onPress`). Nothing is sent by either.
 */
export function EntryLegButtons({
  legs,
  y,
  height,
  onPress,
}: {
  // A holding's, or a pending Open's
  legs: Pick<EntryLegsOnChart, 'name' | 'kinds' | 'onAdd'>
  y: number
  height: number
  onPress: (kind: LegKind, event: PointerEvent) => void
}) {
  const top = Math.max(0, Math.min(y - HEIGHT / 2, height - HEIGHT))
  return BUTTONS.filter(({ kind }) => legs.kinds.includes(kind)).map(({ kind, text, name }) => (
    <button
      key={kind}
      type="button"
      className={`entry-leg entry-leg-${kind}`}
      style={{ top }}
      title={`Add a ${name}: click for the last distance, or drag to a price`}
      aria-label={`Add a ${name} on ${legs.name}`}
      onPointerDown={(event) => onPress(kind, event)}
      // The pointer's click is the chart's, on release; this is the keyboard's
      onClick={(event) => {
        if (event.detail === 0) legs.onAdd(kind)
      }}
    >
      {text}
    </button>
  ))
}
