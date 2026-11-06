// The Open dialog's model (spec 25): pure, so vitest reads it.

export type Side = 'long' | 'short'

/** What the backend says an Open would send (`POST /api/orders/preview`). */
export type OpenPreview = {
  symbol: string
  side: Side
  mode: 'paper' | 'live'
  order_type: 'MKT' | 'LMT'
  entry: number
  quantity: number
  cost: number
  stop_loss: number | null
  take_profit: number | null
}

/** An Open as asked: no quantity is the Budget's. */
export type OpenRequest = {
  symbol: string
  side: Side
  quantity: number | null
}

/** Whether a key that opens the dialog may: not typing, not over a selection, no dialog open. */
export function opensFromKey(context: {
  inTextField: boolean
  hasSelection: boolean
  dialogOpen: boolean
}): boolean {
  return !context.inTextField && !context.hasSelection && !context.dialogOpen
}

export type ParsedQuantity =
  | { type: 'blank' }
  | { type: 'quantity'; value: number }
  | { type: 'invalid' }

/** The quantity field's text: blank (the Budget sizes it), a whole positive number, or invalid. */
export function parseQuantity(text: string): ParsedQuantity {
  const trimmed = text.trim()
  if (trimmed === '') return { type: 'blank' }
  if (!/^\d+$/.test(trimmed)) return { type: 'invalid' }
  const value = Number(trimmed)
  return value > 0 ? { type: 'quantity', value } : { type: 'invalid' }
}

/** The dialog's title. */
export function openTitle(side: Side, symbol: string): string {
  return `Open ${side === 'long' ? 'Long' : 'Short'} ${symbol}`
}

const MONEY = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
})

export function formatDollars(value: number): string {
  return MONEY.format(value)
}

/** The preview's cost as a sum: `2 × $100.00 = $200.00`. */
export function describeCost(preview: OpenPreview): string {
  return `${preview.quantity.toLocaleString('en-US')} × ${formatDollars(preview.entry)} = ${formatDollars(preview.cost)}`
}

/** Whether Confirm is enabled: a preview of what's typed, and no order in flight. */
export function canConfirm(state: {
  preview: OpenPreview | null
  quantity: ParsedQuantity
  sending: boolean
}): boolean {
  return state.preview !== null && state.quantity.type !== 'invalid' && !state.sending
}
