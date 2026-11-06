// The Open dialog's model (spec 25): pure, so vitest reads it.

export type Side = 'long' | 'short'

/** What an Open buys: shares long or short, or a call or a put (always a long position). */
export type OpenKind = Side | 'call' | 'put'

/** The contract the backend chose, or was told to. */
export type OpenOption = {
  expiration: string
  strike: number
  right: 'C' | 'P'
  delta: number
  con_id: number
}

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
  // Only for an option
  option?: OpenOption
}

/** An Open as asked: no quantity is the Budget's; `con_id` names the option's contract. */
export type OpenRequest = {
  symbol: string
  side: Side
  quantity: number | null
  option?: 'call' | 'put'
  con_id?: number
}

/** The request for what kind of Open, a quantity (null: the Budget's) and, for an option, its contract. */
export function requestOf(
  kind: OpenKind,
  symbol: string,
  quantity: number | null,
  conId?: number,
): OpenRequest {
  if (kind === 'call' || kind === 'put') {
    return {
      symbol,
      side: 'long',
      quantity,
      option: kind,
      ...(conId === undefined ? {} : { con_id: conId }),
    }
  }
  return { symbol, side: kind, quantity }
}

/** The side of the position an Open takes, which colors Confirm: a call is long, a put short. */
export function sideOf(kind: OpenKind): Side {
  return kind === 'long' || kind === 'call' ? 'long' : 'short'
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
export function openTitle(kind: OpenKind, symbol: string): string {
  switch (kind) {
    case 'call':
      return `Buy Call ${symbol}`
    case 'put':
      return `Buy Put ${symbol}`
    default:
      return `Open ${kind === 'long' ? 'Long' : 'Short'} ${symbol}`
  }
}

const MONEY = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
})

export function formatDollars(value: number): string {
  return MONEY.format(value)
}

/** The preview's cost as a sum: `2 × $100.00 = $200.00`; an option's counts its 100 shares. */
export function describeCost(preview: OpenPreview): string {
  const times = preview.option ? ' × 100' : ''
  return `${preview.quantity.toLocaleString('en-US')} × ${formatDollars(preview.entry)}${times} = ${formatDollars(preview.cost)}`
}

const EXPIRY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
const STRIKE = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 })

/** The contract chosen: `Oct 22 · 101 C · Δ 0.40`. */
export function describeContract(option: OpenOption): string {
  const expiration = EXPIRY.format(new Date(`${option.expiration}T00:00:00Z`))
  return `${expiration} · ${STRIKE.format(option.strike)} ${option.right} · Δ ${option.delta.toFixed(2)}`
}

/** Whether Confirm is enabled: a preview of what's typed, and no order in flight. */
export function canConfirm(state: {
  preview: OpenPreview | null
  quantity: ParsedQuantity
  sending: boolean
}): boolean {
  return state.preview !== null && state.quantity.type !== 'invalid' && !state.sending
}
