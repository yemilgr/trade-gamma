import { useEffect, useRef } from 'react'
import { formatQty, instrumentName } from '../account.ts'
import { closeRows, selectedRow, stepSelection, type PickList } from '../closeList.ts'
import type { AccountMessage, PositionRow } from '../types.ts'
import { stoppable, stopNow } from '../underlyingStop.ts'
import { DialogBackdrop } from './DialogBackdrop.tsx'
import { ContractText } from './ContractText.tsx'

type Props = {
  list: PickList
  // The ticker of the chart, whose shares and options are listed
  symbol: string
  // The shortcut it is for: a stop's, a take profit's or a trail's
  kind: 'stop' | 'take_profit' | 'trail'
  account: AccountMessage | null
  onChange: (list: PickList) => void
  onChoose: (position: PositionRow) => void
  onClose: () => void
}

/**
 * The holdings of a ticker the stop's, the take profit's or the trail's shortcut can be for (specs 73 and 76), when
 * there are several: ↑ and ↓ pick one, Enter or a double click arms the bar
 * for it. Nothing is sent from here.
 */
export function StopListDialog({ list, symbol, kind, account, onChange, onChoose, onClose }: Props) {
  const listbox = useRef<HTMLUListElement>(null)
  const rows = closeRows(list, stoppable(account, symbol))
  const row = selectedRow(list, rows)

  useEffect(() => listbox.current?.focus(), [])

  // The row selected stays in view as it moves
  useEffect(() => {
    listbox.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [list.selected])

  return (
    <DialogBackdrop onClose={onClose} field={listbox}>
      <div
        className="close-list"
        role="dialog"
        aria-modal="true"
        aria-labelledby="stop-list-title"
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            onClose()
          } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            onChange({ ...list, selected: stepSelection(list, rows, event.key === 'ArrowDown' ? 1 : -1) })
          } else if (event.key === 'Enter' && !(event.target instanceof HTMLButtonElement)) {
            // On a button it's the button's own
            event.preventDefault()
            if (!event.repeat && row) onChoose(row)
          }
        }}
      >
        <div className="close-list-head" data-dialog-handle>
          <h2 id="stop-list-title">Place a {kind === 'trail' ? 'trailing stop' : kind === 'take_profit' ? 'take profit' : 'stop'} · {symbol}</h2>
        </div>
        <ul
          ref={listbox}
          className="close-list-rows"
          role="listbox"
          tabIndex={0}
          aria-label={`Open positions on ${symbol}`}
          aria-activedescendant={row ? `stop-list-${row.id}` : undefined}
        >
          {rows.map((position) => (
            <li
              key={position.id}
              id={`stop-list-${position.id}`}
              role="option"
              aria-selected={position.id === list.selected}
              className="close-list-row stop-list-row"
              onClick={() => onChange({ ...list, selected: position.id })}
              onDoubleClick={() => onChoose(position)}
            >
              <strong>
                  <ContractText text={instrumentName(position)} />
                </strong>
              <span className="close-list-qty">{formatQty(position.qty)}</span>
              <span className="close-list-order">{stopNow(position, account?.available ? account.orders : [])}</span>
            </li>
          ))}
        </ul>
        {rows.length === 0 && <p className="close-detail">No open positions</p>}
        <p className="close-detail">↑↓ select · Enter, then click the price on the chart · Esc cancel</p>
        <div className="confirm-actions">
          <button type="button" className="confirm-cancel" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="confirm-go" disabled={row === null} onClick={() => row && onChoose(row)}>
            Choose price
          </button>
        </div>
      </div>
    </DialogBackdrop>
  )
}
