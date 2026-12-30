import { useState } from 'react'
import type { LegKind } from '../bracket.ts'
import type { Drawing } from '../drawings.ts'
import type { EntryAnchor } from '../chart/entryAnchor.ts'
import type { Session } from '../marketStatus.ts'
import { openTitle, parseQuantity, type EntryQuote } from '../openOrder.ts'
import type { Click } from '../pendingBracket.ts'
import { kindOf, legAt, openBar, type PendingOpen } from '../pendingOpen.ts'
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
  // The market's, which an option waits for
  session: Session
  onDrag: (id: number, kind: LegKind, raw: number) => void
  onRemove: (id: number, kind: LegKind) => void
  // Its SL or TP button: at the distance kept, or where it was dropped
  onAdd: (kind: LegKind, raw?: number) => void
  // The shares typed, null for the automatic quantity
  onQuantity: (quantity: number | null) => void
  onTransmit: (click: Click) => void
  onDiscard: () => void
  // The position it is entered from, as it is while dragged (spec 75), null once let go
  onDrawingDrag: (drawing: Drawing | null) => void
}

// Room the bar takes, to keep it on the pane; a future's says more
const HEIGHT = 130
const FUTURE_HEIGHT = 170
// A drawn entry's says how it waits and what to warn of, and an option's bought now its quote and session
const WAITS_HEIGHT = 56
// An option's names its contract and its premium
const OPTION_HEIGHT = 70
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
  const bar = openBar(shown, { account: open.account, mode: open.mode, quote: open.quote, session: open.session })
  const { y, height } = anchor ?? NO_ENTRY
  const { future } = bar
  const room = (future ? FUTURE_HEIGHT : HEIGHT) + (bar.waits || shown.option ? WAITS_HEIGHT : 0) + (shown.option ? OPTION_HEIGHT : 0)
  const top = Math.max(4, Math.min(y - 14, height - room))
  const month = future?.month ? ` · ${future.month}` : ''
  const title = openTitle(kindOf(shown), shown.symbol) + month
  const { bid, ask, spread } = bar.bidAsk
  const numbers = [
    bar.cost !== null && `Cost ${bar.cost}`,
    !!future?.margin && `Margin ${future.margin}`,
    !!future?.notional && `Notional ${future.notional}`,
    bar.risk !== null && `Risk ${bar.risk}`,
    bar.cap,
  ].filter(Boolean)
  return (
    <div className="pending-bar pending-open-bar" style={{ top }} role="group" aria-label={`Pending ${title}`}>
      <span className={`term term-${shown.side}`}>{title}</span>
      <TransmitRow
        mode={bar.mode}
        label={bar.label}
        disabled={bar.disabled}
        sending={bar.sending}
        reason={bar.reason}
        discardLabel={`Discard the pending ${title}`}
        onTransmit={open.onTransmit}
        onDiscard={open.onDiscard}
      >
        {bar.quantity !== null && (
          <QuantityField
            // Another pending Open drops what was being typed
            key={open.id}
            shown={bar.quantity}
            unit={future || shown.option ? 'contracts' : 'sh'}
            value={shown.quantity}
            disabled={bar.sending}
            onChange={open.onQuantity}
          />
        )}
      </TransmitRow>
      {bar.option && (
        <>
          <p>{bar.option.contract}</p>
          <p>{bar.option.premium}</p>
        </>
      )}
      {numbers.length > 0 && <p>{numbers.join(' · ')}</p>}
      {bar.option && (
        <>
          {bar.option.loss !== null && <p>Loss at stop {bar.option.loss}</p>}
          <p>{bar.option.target}</p>
          {bar.option.warnings.map((warning) => (
            <p key={warning} className="pending-bar-warning">
              {warning}
            </p>
          ))}
        </>
      )}
      {future?.loss && <p>Loss at stop {future.loss}</p>}
      {future?.overRisk && <p className="pending-bar-warning">{future.overRisk}</p>}
      {(bid !== null || ask !== null) && (
        <p className={open.quote?.stale ? 'open-dialog-stale' : undefined}>
          Bid / Ask <span className="open-dialog-bid">{bid ?? '--'}</span> /{' '}
          <span className="open-dialog-ask">{ask ?? '--'}</span>
          {spread !== null && ` · ${spread}`}
        </p>
      )}
      {bar.waits && (
        <>
          {bar.waits.order !== null && <p>Waits at IB: {bar.waits.order}</p>}
          <p className="pending-bar-warning">{bar.waits.warning}</p>
        </>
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

/**
 * The shares or contracts by Transmit, a click making them a field: Enter or leaving it
 * takes what's typed (blank: the automatic quantity), Escape drops it. What
 * isn't a whole number above 0 changes nothing.
 */
function QuantityField({
  shown,
  unit,
  value,
  disabled,
  onChange,
}: {
  shown: string
  unit: 'sh' | 'contracts'
  value: number | null
  disabled: boolean
  onChange: (quantity: number | null) => void
}) {
  const [text, setText] = useState<string | null>(null)
  if (text === null) {
    return (
      <button
        type="button"
        className="pending-bar-quantity"
        disabled={disabled}
        title={value === null ? 'Change the quantity' : 'Change the quantity (blank: automatic)'}
        aria-label={`Quantity: ${shown} ${unit === 'sh' ? 'shares' : unit}. Change`}
        onClick={() => setText(shown.replace(/\D/g, ''))}
      >
        {shown} {unit}
      </button>
    )
  }
  const parsed = parseQuantity(text)
  const commit = () => {
    setText(null)
    // Left as it was, an automatic quantity stays automatic
    if (parsed.type === 'invalid' || (value === null && text === shown.replace(/\D/g, ''))) return
    onChange(parsed.type === 'blank' ? null : parsed.value)
  }
  return (
    <input
      className="pending-bar-quantity"
      value={text}
      placeholder="auto"
      inputMode="numeric"
      autoComplete="off"
      spellCheck={false}
      autoFocus
      aria-label="Quantity"
      aria-invalid={parsed.type === 'invalid'}
      onFocus={(event) => event.target.select()}
      onChange={(event) => setText(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' && event.key !== 'Escape') return
        // Neither transmits nor discards the pending Open
        event.preventDefault()
        event.stopPropagation()
        if (event.key === 'Enter') commit()
        else setText(null)
      }}
    />
  )
}
