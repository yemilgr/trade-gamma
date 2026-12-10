import type { LegKind } from '../bracket.ts'
import type { EntryAnchor } from '../chart/entryAnchor.ts'
import type { Click, PendingBracket, TransmitBar } from '../pendingBracket.ts'

/** A pending Bracket as its chart draws it, and what hears the chart's gestures. */
export type BracketOnChart = {
  pending: PendingBracket
  bar: TransmitBar
  // The account's, null while it says nothing
  mode: 'paper' | 'live' | null
  onDrag: (id: number, kind: LegKind, raw: number) => void
  onRemove: (id: number, kind: LegKind) => void
  onTransmit: (click: Click) => void
  onDiscard: () => void
}

// Room the bar takes, to keep it on the pane
const HEIGHT = 56

/**
 * The bar by the entry line (spec 55): the account's mode, Transmit and ✕,
 * with why Transmit is off, or what is resent. Kept on the pane when the entry
 * is off it. Enter never transmits.
 */
export function PendingBracketBar({ bracket, y, height, axis }: { bracket: BracketOnChart } & EntryAnchor) {
  const { bar, mode, pending, onTransmit, onDiscard } = bracket
  const top = Math.max(4, Math.min(y - 14, height - HEIGHT))
  return (
    <div className="pending-bar" style={{ top, right: axis + 8 }} role="group" aria-label={`Pending Bracket on ${pending.name}`}>
      <div className="pending-bar-actions">
        {mode && <span className={`account-mode account-mode-${mode}`}>{mode === 'paper' ? 'PAPER' : 'LIVE'}</span>}
        <button
          type="button"
          className={bar.label === 'Confirm LIVE' ? 'pending-bar-go pending-bar-confirm' : 'pending-bar-go'}
          disabled={bar.disabled}
          title={bar.reason ?? undefined}
          onClick={(event) => onTransmit({ at: performance.now(), detail: event.detail })}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.preventDefault()
          }}
        >
          {bar.sending ? 'Sending…' : bar.label}
        </button>
        <button
          type="button"
          className="pending-bar-discard"
          disabled={bar.sending}
          title="Discard (Esc)"
          aria-label={`Discard the pending Bracket on ${pending.name}`}
          onClick={onDiscard}
        >
          ✕
        </button>
      </div>
      {bar.reason !== null && (
        <p className="pending-bar-reason" role="status">
          {bar.reason}
        </p>
      )}
      {bar.note !== null && <p className="pending-bar-note">{bar.note}</p>}
    </div>
  )
}
