import { useCallback, useRef } from 'react'
import { instrumentName, type PositionAction } from '../account.ts'
import { positionMenuAt, positionMenuItems } from '../positionMenu.ts'
import type { OrderRow, PositionRow } from '../types.ts'
import { useDismiss } from './useDismiss.ts'

type Props = {
  row: PositionRow
  orders: OrderRow[]
  // Where the right click was, in the window
  at: { x: number; y: number }
  onAction: (action: PositionAction) => void
  onClose: () => void
}

/** The menu a right click on a holding's row opens: all of its actions, the ones that can't be done now disabled with the reason. */
export function PositionMenu({ row, orders, at, onAction, onClose }: Props) {
  const root = useRef<HTMLDivElement>(null)
  const items = positionMenuItems(row, orders)
  const { left, top } = positionMenuAt(at, { width: window.innerWidth, height: window.innerHeight }, items.length)
  const close = useCallback(() => onClose(), [onClose])
  useDismiss(true, root, close)

  return (
    <div
      ref={root}
      className="position-menu"
      role="menu"
      aria-label={instrumentName(row)}
      style={{ left, top }}
      onContextMenu={(event) => event.preventDefault()}
    >
      {items.map((item, index) => (
        <button
          key={item.kind}
          type="button"
          role="menuitem"
          autoFocus={index === 0}
          disabled={item.reason !== null}
          title={item.reason ?? undefined}
          onClick={() => {
            onClose()
            onAction({ row, kind: item.kind })
          }}
        >
          {item.label}
        </button>
      ))}
    </div>
  )
}
