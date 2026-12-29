import { useEffect, useRef, useState } from 'react'
import { closeLabel, closeOrder, closesAt, formatQty, instrumentName, pnlTone } from '../account.ts'
import { closeHolding, reasonOf } from '../api.ts'
import { closeRows, listPercent, selectedRow, stepSelection, type CloseList } from '../closeList.ts'
import type { Session } from '../marketStatus.ts'
import type { AccountMessage, PositionRow } from '../types.ts'
import { PnlText } from './accountRows.tsx'
import { DialogBackdrop } from './DialogBackdrop.tsx'
import { ContractText } from './ContractText.tsx'

type Props = {
  list: CloseList
  account: AccountMessage | null
  onChange: (list: CloseList) => void
  // The market's, which says how shares close
  session: Session
  // What to tell of a close that went out
  onNotice: (notice: string) => void
  onClose: () => void
}

/**
 * The holdings a close shortcut lists (spec 61): ↑ and ↓ pick one and Enter
 * closes the list's percent of it at market (shares outside regular hours, at a
 * limit: spec 66), with no other question. ⇧1–⇧9,
 * Space, ⇧Esc and ⇧0 change the percent; Escape, Cancel or a click outside send
 * nothing. If the backend refuses, the list stays with its reason.
 */
export function CloseListDialog({ list, account, onChange, session, onNotice, onClose }: Props) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Set at once, where `busy` waits for the next render: a second Enter
  // can't send the close twice
  const sending = useRef(false)
  const listbox = useRef<HTMLUListElement>(null)

  const rows = account?.available ? closeRows(list, account.positions) : []
  const row = selectedRow(list, rows)
  const stale = !account?.available || account.stale
  const label = row ? closeLabel(row, list.percent) : 'Close'

  useEffect(() => listbox.current?.focus(), [])

  // The row selected stays in view as it moves
  useEffect(() => {
    listbox.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [list.selected])

  // A refusal is about what was asked: gone as that changes
  const change = (next: Partial<CloseList>) => {
    if (sending.current) return
    setError(null)
    onChange({ ...list, ...next })
  }

  const cancel = () => {
    if (!sending.current) onClose()
  }

  const go = async (position: PositionRow | null) => {
    if (position === null || stale || sending.current) return
    sending.current = true
    setBusy(true)
    setError(null)
    try {
      const done = await closeHolding(position.id, position.qty, list.percent)
      onClose()
      if (done.notice) onNotice(done.notice)
    } catch (failure) {
      setError(reasonOf(failure))
      setBusy(false)
      sending.current = false
    }
  }

  const percentText = list.percent === 100 ? 'all' : `${list.percent}%`

  return (
    <DialogBackdrop onClose={cancel} field={listbox}>
      <div
        className="close-list"
        role="dialog"
        aria-modal="true"
        aria-labelledby="close-list-title"
        onKeyDown={(event) => {
          // On a button, Space is the button's own
          const onButton = event.target instanceof HTMLButtonElement
          const percent = onButton && event.code === 'Space' ? null : listPercent(event.nativeEvent)
          if (percent !== null) {
            event.preventDefault()
            change({ percent })
          } else if (event.key === 'Escape') {
            event.preventDefault()
            cancel()
          } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            change({ selected: stepSelection(list, rows, event.key === 'ArrowDown' ? 1 : -1) })
          } else if (event.key === 'Enter' && !onButton) {
            // On a button it's the button's own
            event.preventDefault()
            if (!event.repeat) void go(row)
          }
        }}
      >
        <div className="close-list-head" data-dialog-handle>
          <h2 id="close-list-title">Close positions · {percentText}</h2>
          {account?.available && (
            <span className={`account-mode account-mode-${account.mode}`}>
              {account.mode === 'paper' ? 'PAPER' : 'LIVE'}
            </span>
          )}
        </div>
        <ul
          ref={listbox}
          className="close-list-rows"
          role="listbox"
          tabIndex={0}
          aria-label="Open positions"
          aria-activedescendant={row ? `close-list-${row.id}` : undefined}
        >
          {rows.map((position) => {
            const { action, quantity } = closeOrder(position, list.percent)
            return (
              <li
                key={position.id}
                id={`close-list-${position.id}`}
                role="option"
                aria-selected={position.id === list.selected}
                className="close-list-row"
                onClick={() => change({ selected: position.id })}
              >
                <strong>
                  <ContractText text={instrumentName(position)} />
                </strong>
                <span className="close-list-qty">{formatQty(position.qty)}</span>
                <span className={`close-list-pnl account-pnl-${pnlTone(position.unrealized)}`}>
                  <PnlText amount={position.unrealized} percent={position.unrealized_pct} />
                </span>
                <span className="close-list-order">
                  {action === 'SELL' ? 'Sell' : 'Buy'} {quantity} of {Math.abs(Math.round(position.qty))}
                </span>
              </li>
            )
          })}
        </ul>
        {rows.length === 0 && <p className="close-detail">No open positions</p>}
        {stale && <p className="close-detail">Account data is out of date: nothing can be sent</p>}
        {error && (
          <p className="close-error" role="alert">
            {error}
          </p>
        )}
        <p className="close-detail">
          ↑↓ select · Enter send {row && closesAt(row, session) === 'limit' ? 'at a limit (it may not fill at once)' : 'at market'} · ⇧1–⇧9, Space (50%), ⇧Esc or ⇧0 (all) · Esc cancel
        </p>
        <div className="confirm-actions">
          <button type="button" className="confirm-cancel" onClick={cancel}>
            Cancel
          </button>
          <button type="button" className="confirm-go" disabled={busy || stale || row === null} onClick={() => void go(row)}>
            {label}
          </button>
        </div>
      </div>
    </DialogBackdrop>
  )
}
