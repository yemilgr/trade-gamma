import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import {
  accountNotices,
  accountSummary,
  clampDrawerHeight,
  formatAmount,
  formatMoney,
  formatPnl,
  formatQty,
  instrumentName,
  orderPrice,
  pnlTone,
  rowTicker,
  sortOrders,
  sortPositions,
  type DrawerState,
  type PnlTone,
} from '../account.ts'
import { ACCOUNT } from '../shortcut.ts'
import type { AccountMessage, Instrument, OrderRow, PositionRow } from '../types.ts'
import { ChevronGlyph } from './icons.tsx'

type Props = {
  // As last heard; null before the backend has any
  account: AccountMessage | null
  state: DrawerState
  onToggle: () => void
  // The height the drawer was dragged to, once the pointer is let go
  onHeight: (height: number) => void
  // A row clicked: the ticker of its underlying, to load in the active chart
  onLoad: (symbol: string) => void
}

// Pixels a key press moves the drawer's edge
const KEY_STEP = 16

function useWindowHeight(): number {
  const [height, setHeight] = useState(window.innerHeight)
  useEffect(() => {
    const onResize = () => setHeight(window.innerHeight)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  return height
}

/**
 * The account, under the charts and across the whole app: one line while it's
 * closed, and open the account's header (spec 21), as tall as its top edge
 * is dragged to, at most half the window. It only reads.
 */
export function AccountDrawer({ account, state, onToggle, onHeight, onLoad }: Props) {
  const windowHeight = useWindowHeight()
  // The height while the edge is being dragged
  const [dragged, setDragged] = useState<number | null>(null)
  const drag = useRef<{ startY: number; startHeight: number } | null>(null)
  const height = clampDrawerHeight(dragged ?? state.height, windowHeight)
  const toggleTitle = `${state.open ? 'Hide' : 'Show'} account · ${ACCOUNT.hint}`

  const startDrag = (event: PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { startY: event.clientY, startHeight: height }
  }
  const moveDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return
    // Up makes it taller
    const { startY, startHeight } = drag.current
    setDragged(clampDrawerHeight(startHeight + startY - event.clientY, windowHeight))
  }
  const endDrag = () => {
    if (!drag.current) return
    drag.current = null
    if (dragged !== null) onHeight(dragged)
    setDragged(null)
  }
  const keyResize = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === 'ArrowUp' ? KEY_STEP : event.key === 'ArrowDown' ? -KEY_STEP : 0
    if (step === 0) return
    event.preventDefault()
    onHeight(clampDrawerHeight(height + step, windowHeight))
  }

  if (!state.open) {
    return (
      <section className="account-drawer" aria-label="Account">
        <button
          type="button"
          className="account-strip"
          aria-expanded={false}
          aria-controls="account-body"
          aria-keyshortcuts={ACCOUNT.keys}
          title={toggleTitle}
          onClick={onToggle}
        >
          <ChevronGlyph open={false} />
          <span className="account-strip-text">{accountSummary(account)}</span>
          {account?.available && <ModeBadge mode={account.mode} />}
        </button>
      </section>
    )
  }

  return (
    <section className="account-drawer account-open" aria-label="Account" style={{ height }}>
      <div
        className="account-resize"
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize account"
        aria-valuenow={height}
        tabIndex={0}
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onKeyDown={keyResize}
      />
      <div id="account-body" className="account-body">
        <div className="account-top">
          <h2 className="account-title">Account</h2>
          <button
            type="button"
            className="account-toggle"
            aria-expanded
            aria-controls="account-body"
            aria-keyshortcuts={ACCOUNT.keys}
            aria-label="Hide account"
            title={toggleTitle}
            onClick={onToggle}
          >
            <ChevronGlyph open />
          </button>
        </div>
        <AccountHeader account={account} />
        {account?.available && (
          <div className="account-tables">
            <PositionsTable positions={account.positions} onLoad={onLoad} />
            <OrdersTable orders={account.orders} onLoad={onLoad} />
          </div>
        )}
      </div>
    </section>
  )
}

function ModeBadge({ mode }: { mode: 'paper' | 'live' }) {
  return <span className={`account-mode account-mode-${mode}`}>{mode === 'paper' ? 'PAPER' : 'LIVE'}</span>
}

function AccountHeader({ account }: { account: AccountMessage | null }) {
  if (account === null || !account.available) {
    return <p className="account-note">{accountSummary(account)}</p>
  }
  const tone = pnlTone(account.daily_pnl)
  return (
    <>
      <dl className="account-header">
        <Field label="Account">
          {account.account} <ModeBadge mode={account.mode} />
        </Field>
        <Field label="Net Liq">{formatMoney(account.net_liquidation)}</Field>
        <Field label="Cash">{formatMoney(account.cash)}</Field>
        <Field label="Buying Power">{formatMoney(account.buying_power)}</Field>
        <Field label="Daily P&L" tone={tone}>
          {formatPnl(account.daily_pnl, account.daily_pnl_pct)}
        </Field>
      </dl>
      {accountNotices(account).map((notice) => (
        <p key={notice} className="account-note">
          {notice}
        </p>
      ))}
    </>
  )
}

function Field({
  label,
  tone = 'neutral',
  children,
}: {
  label: string
  tone?: PnlTone
  children: React.ReactNode
}) {
  return (
    <div className="account-field">
      <dt>{label}</dt>
      <dd className={`account-pnl-${tone}`}>{children}</dd>
    </div>
  )
}

function Pnl({ amount, percent }: { amount: number | null; percent: number | null }) {
  return <td className={`num account-pnl-${pnlTone(amount)}`}>{formatPnl(amount, percent)}</td>
}

// A row that loads its underlying in the chart when clicked, or with Enter on
// its instrument's button; one with no ticker to load (a future) does nothing
function InstrumentRow({
  instrument,
  onLoad,
  children,
}: {
  instrument: Instrument
  onLoad: (symbol: string) => void
  children: React.ReactNode
}) {
  const ticker = rowTicker(instrument)
  return (
    <tr
      className={ticker === null ? undefined : 'account-row-loads'}
      onClick={ticker === null ? undefined : () => onLoad(ticker)}
    >
      <td>
        <button
          type="button"
          className="account-row-button"
          disabled={ticker === null}
          title={ticker === null ? undefined : `Load ${ticker}`}
        >
          {instrumentName(instrument)}
        </button>
      </td>
      {children}
    </tr>
  )
}

function PositionsTable({
  positions,
  onLoad,
}: {
  positions: PositionRow[]
  onLoad: (symbol: string) => void
}) {
  return (
    <div className="account-table-scroll" role="region" aria-label="Positions">
      <table className="account-table">
        <caption>Positions</caption>
        <thead>
          <tr>
            <th>Symbol</th>
            <th className="num">Qty</th>
            <th className="num">Cost</th>
            <th className="num">Mkt Value</th>
            <th className="num">Unrealized (%)</th>
            <th className="num">Realized (%)</th>
          </tr>
        </thead>
        <tbody>
          {sortPositions(positions).map((row) => (
            <InstrumentRow key={row.id} instrument={row} onLoad={onLoad}>
              <td className="num">{formatQty(row.qty)}</td>
              <td className="num">{formatAmount(row.cost)}</td>
              <td className="num">{formatAmount(row.market_value)}</td>
              <Pnl amount={row.unrealized} percent={row.unrealized_pct} />
              <Pnl amount={row.realized} percent={row.realized_pct} />
            </InstrumentRow>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function OrdersTable({
  orders,
  onLoad,
}: {
  orders: OrderRow[]
  onLoad: (symbol: string) => void
}) {
  return (
    <div className="account-table-scroll" role="region" aria-label="Open orders">
      <table className="account-table">
        <caption>Open orders</caption>
        <thead>
          <tr>
            <th>Symbol</th>
            <th>Side</th>
            <th className="num">Qty</th>
            <th>Type</th>
            <th className="num">Price</th>
            <th>TIF</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {sortOrders(orders).map((row) => (
            <InstrumentRow key={row.id} instrument={row} onLoad={onLoad}>
              <td>{row.side}</td>
              <td className="num">{formatQty(row.qty)}</td>
              <td>{row.type}</td>
              <td className="num">{orderPrice(row)}</td>
              <td>{row.tif}</td>
              <td>{row.status}</td>
            </InstrumentRow>
          ))}
        </tbody>
      </table>
    </div>
  )
}
