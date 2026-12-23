// The menu a right click on a holding's row opens (spec 45): its actions, and where it opens

import { breakEvenDisabled, breakEvenTrailDisabled, type PositionAction } from './account.ts'
import { bracketDisabled } from './pendingBracket.ts'
import type { OrderRow, PositionRow } from './types.ts'

export const POSITION_MENU_WIDTH = 190
export const ITEM_HEIGHT = 28

export type PositionMenuItem = {
  label: string
  kind: PositionAction['kind']
  // Why it can't be done now, null if it can
  reason: string | null
}

/** Every action of a holding, the ones that can't be done now with their reason. */
export function positionMenuItems(
  row: PositionRow,
  orders: OrderRow[],
  trails: readonly { con_id: number }[] = [],
): PositionMenuItem[] {
  const breakEven = breakEvenDisabled(row, orders)
  return [
    { label: 'Close', kind: 'close', reason: null },
    { label: 'Close Half', kind: 'half', reason: null },
    { label: 'BE Stop', kind: 'be-stop', reason: breakEven },
    { label: 'BE Trail', kind: 'be-trail', reason: breakEvenTrailDisabled(row, orders, trails) },
    { label: 'Create Bracket', kind: 'bracket', reason: bracketDisabled(row, orders) },
  ]
}

/** Where the menu's corner goes: at the click, moved back in when it would run past the window's right or bottom edge. */
export function positionMenuAt(
  at: { x: number; y: number },
  window: { width: number; height: number },
  items: number,
): { left: number; top: number } {
  const height = items * ITEM_HEIGHT + 8
  return {
    left: Math.max(0, Math.min(at.x, window.width - POSITION_MENU_WIDTH)),
    top: Math.max(0, Math.min(at.y, window.height - height)),
  }
}
