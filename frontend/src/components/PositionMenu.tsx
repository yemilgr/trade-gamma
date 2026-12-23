import { useCallback, useRef } from 'react'
import { instrumentName, type PositionAction } from '../account.ts'
import { positionMenuAt, positionMenuItems } from '../positionMenu.ts'
import type { PositionTab } from '../positionTabs.ts'
import type { OrderRow, PositionRow } from '../types.ts'
import { useDismiss } from './useDismiss.ts'

type Props = {
  row: PositionRow
  orders: OrderRow[]
  trails: readonly { con_id: number }[]
  // Where the right click was, in the window
  at: { x: number; y: number }
  onAction: (action: PositionAction) => void
  // The other tabs the holding can go to (spec 54)
  moveTo: PositionTab[]
  onMove: (tab: string) => void
  onClose: () => void
}

/** The menu a right click on a holding's row opens: all of its actions, the ones that can't be done now disabled with the reason, and the tabs it can move to. */
export function PositionMenu({ row, orders, trails, at, moveTo, onMove, onAction, onClose }: Props) {
  const root = useRef<HTMLDivElement>(null)
  const items = positionMenuItems(row, orders, trails)
  const { left, top } = positionMenuAt(at, { width: window.innerWidth, height: window.innerHeight }, items.length + (moveTo.length > 0 ? moveTo.length + 1 : 0))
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
      {moveTo.length > 0 && <div className="position-menu-separator" role="separator" />}
      {moveTo.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="menuitem"
          onClick={() => {
            onClose()
            onMove(tab.id)
          }}
        >
          Move to {tab.name}
        </button>
      ))}
    </div>
  )
}
