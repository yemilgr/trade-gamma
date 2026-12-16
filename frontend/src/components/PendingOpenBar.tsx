import type { LegKind } from '../bracket.ts'
import type { EntryAnchor } from '../chart/entryAnchor.ts'
import { openTitle, type EntryQuote } from '../openOrder.ts'
import type { Click } from '../pendingBracket.ts'
import { legAt, openBar, type PendingOpen } from '../pendingOpen.ts'
import type { AccountMessage } from '../types.ts'
import { TransmitRow } from './PendingBracketBar.tsx'

/** A pending Open as its chart draws it, and what hears the chart's gestures. */
export type OpenOnChart = {
  // Tells one pending Open from another, apart from a holding's con_id
  id: number
  pending: PendingOpen
  account: AccountMessage | null
  mode: 'paper' | 'live' | null
  quote: EntryQuote | null
  onDrag: (id: number, kind: LegKind, raw: number) => void
  onRemove: (id: number, kind: LegKind) => void
  // Its SL or TP button: at the distance kept, or where it was dropped
  onAdd: (kind: LegKind, raw?: number) => void
  onTransmit: (click: Click) => void
  onDiscard: () => void
}

// Room the bar takes, to keep it on the pane
const HEIGHT = 130
// Before there is an entry to sit by
const NO_ENTRY: EntryAnchor = { y: 54, height: Infinity, axis: 0 }

/**
 * The bar of a pending Open (spec 67), on the entry line right of its SL and TP
 * buttons, clear of the legs' pills: what would be sent, the warnings of the
 * Open dialog, Transmit and ✕. `held`: the leg under the pointer, which the
 * quantity follows.
 */
export function PendingOpenBar({
  open,
  held,
  anchor,
}: {
  open: OpenOnChart
  held: { kind: LegKind; raw: number } | null
  anchor: EntryAnchor | null
}) {
  const shown = held ? legAt(open.pending, held.kind, held.raw) : open.pending
  const bar = openBar(shown, { account: open.account, mode: open.mode, quote: open.quote })
  const { y, height } = anchor ?? NO_ENTRY
  const top = Math.max(4, Math.min(y - 14, height - HEIGHT))
  const title = openTitle(shown.side, shown.symbol)
  const { bid, ask, spread } = bar.bidAsk
  const numbers = [
    bar.quantity !== null && `${bar.quantity} sh`,
    bar.cost !== null && `Cost ${bar.cost}`,
    bar.risk !== null && `Risk ${bar.risk}`,
    bar.cap,
  ].filter(Boolean)
  return (
    <div className="pending-bar pending-open-bar" style={{ top }} role="group" aria-label={`Pending ${title}`}>
      <span className={`term term-${shown.side}`}>{title}</span>
      <TransmitRow
        mode={bar.mode === null ? null : bar.mode === 'PAPER' ? 'paper' : 'live'}
        label={bar.label}
        disabled={bar.disabled}
        sending={bar.sending}
        reason={bar.reason}
        discardLabel={`Discard the pending ${title}`}
        onTransmit={open.onTransmit}
        onDiscard={open.onDiscard}
      />
      {numbers.length > 0 && <p>{numbers.join(' · ')}</p>}
      {(bid !== null || ask !== null) && (
        <p className={open.quote?.stale ? 'open-dialog-stale' : undefined}>
          Bid / Ask <span className="open-dialog-bid">{bid ?? '--'}</span> /{' '}
          <span className="open-dialog-ask">{ask ?? '--'}</span>
          {spread !== null && ` · ${spread}`}
        </p>
      )}
      {bar.session !== null && <p className="pending-bar-warning">{bar.session}</p>}
      {bar.reason !== null && (
        <p className="pending-bar-reason" role="status">
          {bar.reason}
        </p>
      )}
    </div>
  )
}
