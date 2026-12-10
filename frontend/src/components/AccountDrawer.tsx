import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import type { ContractTarget } from "../contractChart.ts";
import { PositionMenu } from "./PositionMenu.tsx";
import {
  accountNotices,
  limitParts,
  type TradingLimits,
  accountSummary,
  breakEvenDisabled,
  type PositionAction,
  clampDrawerHeight,
  formatAmount,
  formatMoney,
  formatPnlParts,
  formatAvgPrice,
  formatQty,
  bracketSummary,
  groupOrders,
  legKind,
  instrumentName,
  netTone,
  orderPrice,
  pnlTone,
  rowTicker,
  orderTarget,
  positionTarget,
  tradeTarget,
  type RowTarget,
  sideTone,
  sortPositions,
  sortTrades,
  typeTone,
  ACTIVITY_TABS,
  type ActivityTab,
  type DrawerState,
  type PnlTone,
} from "../account.ts";
import { ACCOUNT, isOwnChartClick, OWN_CHART_CLICK } from "../shortcut.ts";
import type {
  AccountMessage,
  Instrument,
  OrderRow,
  PositionRow,
  TradeSummaryRow,
} from "../types.ts";
import { ChevronGlyph } from "./icons.tsx";
import { resizeOf } from "../orderQuantity.ts";
import { QuantityDialog } from "./QuantityDialog.tsx";
import { CancelOrderDialog } from "./CancelOrderDialog.tsx";

type Props = {
  // As last heard; null before the backend has any
  account: AccountMessage | null;
  state: DrawerState;
  // The trading limits in effect; null until the backend has said
  limits: TradingLimits | null;
  onToggle: () => void;
  // The height the drawer was dragged to, once the pointer is let go
  onHeight: (height: number) => void;
  // The tab of the right panel chosen
  onTab: (tab: ActivityTab) => void;
  // A row clicked: the ticker of its underlying, to load in the active chart,
  // or with ownChart (⌘+click) in its own
  onLoad: (symbol: string, ownChart: boolean) => void;
  // A position row of an option clicked: its contract, likewise
  onLoadContract: (contract: ContractTarget, ownChart: boolean) => void;
  // Whether a Cancel dialog is open, so the page's keys wait for it
  onClosing: (open: boolean) => void;
  // A holding's Close, Close Half or BE button clicked: App opens its dialog
  onPositionAction: (action: PositionAction) => void;
};

// Pixels a key press moves the drawer's edge
const KEY_STEP = 16;

function useWindowHeight(): number {
  const [height, setHeight] = useState(window.innerHeight);
  useEffect(() => {
    const onResize = () => setHeight(window.innerHeight);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return height;
}

/**
 * The account, under the charts and across the whole app: one line while it's
 * closed, and open the account's header (spec 21), as tall as its top edge
 * is dragged to, at most half the window. It only reads.
 */
export function AccountDrawer({
  account,
  state,
  limits,
  onToggle,
  onHeight,
  onTab,
  onLoad,
  onLoadContract,
  onClosing,
  onPositionAction,
}: Props) {
  const windowHeight = useWindowHeight();
  // The height while the edge is being dragged
  const [dragged, setDragged] = useState<number | null>(null);
  const drag = useRef<{ startY: number; startHeight: number } | null>(null);
  const height = clampDrawerHeight(dragged ?? state.height, windowHeight);
  const toggleTitle = `${state.open ? "Hide" : "Show"} account · ${ACCOUNT.hint}`;

  const startDrag = (event: PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { startY: event.clientY, startHeight: height };
  };
  const moveDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    // Up makes it taller
    const { startY, startHeight } = drag.current;
    setDragged(
      clampDrawerHeight(startHeight + startY - event.clientY, windowHeight),
    );
  };
  const endDrag = () => {
    if (!drag.current) return;
    drag.current = null;
    if (dragged !== null) onHeight(dragged);
    setDragged(null);
  };
  const keyResize = (event: KeyboardEvent<HTMLDivElement>) => {
    const step =
      event.key === "ArrowUp"
        ? KEY_STEP
        : event.key === "ArrowDown"
          ? -KEY_STEP
          : 0;
    if (step === 0) return;
    event.preventDefault();
    onHeight(clampDrawerHeight(height + step, windowHeight));
  };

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
    );
  }

  return (
    <section
      className="account-drawer account-open"
      aria-label="Account"
      style={{ height }}
    >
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
        <div className="account-bar">
          <AccountHeader account={account} limits={limits} />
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
        {account?.available && (
          <div className="account-tables">
            <PositionsTable
              positions={account.positions}
              orders={account.orders}
              onLoad={onLoad}
              onLoadContract={onLoadContract}
              onPositionAction={onPositionAction}
            />
            <ActivityPanel
              account={account}
              tab={state.tab}
              onTab={onTab}
              onLoad={onLoad}
              onLoadContract={onLoadContract}
              onClosing={onClosing}
            />
          </div>
        )}
      </div>
    </section>
  );
}

function ModeBadge({ mode }: { mode: "paper" | "live" }) {
  return (
    <span className={`account-mode account-mode-${mode}`}>
      {mode === "paper" ? "PAPER" : "LIVE"}
    </span>
  );
}

// The header's values, and what to warn of, all in the bar's one row
function AccountHeader({
  account,
  limits,
}: {
  account: AccountMessage | null;
  limits: TradingLimits | null;
}) {
  if (account === null || !account.available) {
    return (
      <p className="account-note account-bar-fill">{accountSummary(account)}</p>
    );
  }
  const tone = pnlTone(account.daily_pnl);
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
          <PnlText amount={account.daily_pnl} percent={account.daily_pnl_pct} />
        </Field>
      </dl>
      <p className="account-note account-bar-notices">
        {accountNotices(account).join(" · ")}
      </p>
      <dl className="account-header account-limits">
        <Field
          label="Daily loss limit"
          title="Orders are refused once the day's P&L reaches this loss: a percent of Net Liq"
        >
          <LimitText
            percent={limits?.dailyLoss ?? null}
            base={account.net_liquidation}
            known={limits !== null}
          />
        </Field>
        <Field
          label="Shares budget"
          title="What a share order spends when no quantity is typed: a percent of cash"
        >
          <LimitText
            percent={limits?.sharesBudget ?? null}
            base={account.cash}
            known={limits !== null}
          />
        </Field>
        <Field
          label="Options budget"
          title="What an option order spends when no quantity is typed: a percent of cash"
        >
          <LimitText
            percent={limits?.optionsBudget ?? null}
            base={account.cash}
            known={limits !== null}
          />
        </Field>
      </dl>
    </>
  );
}

// The limit in dollars of the account as it is now, then its % smaller and in monospace
function LimitText({
  percent,
  base,
  known,
}: {
  percent: number | null;
  base: number | null;
  known: boolean;
}) {
  if (!known) return <>--</>;
  const parts = limitParts(percent, base);
  return (
    <>
      {parts.amount}
      {parts.percent !== null && (
        <span className="account-pct"> {parts.percent}</span>
      )}
    </>
  );
}

function Field({
  label,
  tone = "neutral",
  title,
  children,
}: {
  label: string;
  title?: string;
  tone?: PnlTone;
  children: React.ReactNode;
}) {
  return (
    <div className="account-field" title={title}>
      <dt>{label}</dt>
      <dd className={`account-pnl-${tone}`}>{children}</dd>
    </div>
  );
}

// The amount, then its % smaller and in monospace
function PnlText({
  amount,
  percent,
}: {
  amount: number | null;
  percent: number | null;
}) {
  const parts = formatPnlParts(amount, percent);
  return (
    <>
      {parts.amount}
      {parts.percent !== null && (
        <span className="account-pct"> {parts.percent}</span>
      )}
    </>
  );
}

function Pnl({
  amount,
  percent,
}: {
  amount: number | null;
  percent: number | null;
}) {
  return (
    <td className={`num account-pnl-${pnlTone(amount)}`}>
      <PnlText amount={amount} percent={percent} />
    </td>
  );
}

// A row that loads its underlying in the chart when clicked, or with Enter on
// its instrument's button; one with no ticker to load (a future) does nothing
function InstrumentRow({
  instrument,
  onLoad,
  target,
  onLoadContract,
  className,
  icon,
  onContextMenu,
  children,
}: {
  instrument: Instrument;
  onLoad: (symbol: string, ownChart: boolean) => void;
  // What a position or trade row loads: an option's own contract (spec 31)
  target?: RowTarget | null;
  onLoadContract?: (contract: ContractTarget, ownChart: boolean) => void;
  className?: string;
  // Shown before the symbol, outside its button
  icon?: React.ReactNode;
  onContextMenu?: (event: React.MouseEvent) => void;
  children: React.ReactNode;
}) {
  const ticker = rowTicker(instrument);
  const contract = target && onLoadContract && target.kind === "contract" ? target.contract : null;
  const loads = ticker !== null;
  const load = (event: React.MouseEvent) => {
    const ownChart = isOwnChartClick(event);
    if (contract && onLoadContract) onLoadContract(contract, ownChart);
    else if (ticker !== null) onLoad(ticker, ownChart);
  };
  return (
    <tr
      className={
        [loads ? "account-row-loads" : null, className]
          .filter(Boolean)
          .join(" ") || undefined
      }
      onClick={loads ? load : undefined}
      onContextMenu={onContextMenu}
    >
      <td>
        {icon}
        <button
          type="button"
          className="account-row-button"
          disabled={!loads}
          title={!loads ? undefined : `Load ${contract?.name ?? ticker} (${OWN_CHART_CLICK.hint}: its own chart)`}
        >
          {instrumentName(instrument)}
        </button>
      </td>
      {children}
    </tr>
  );
}

function PositionsTable({
  positions,
  orders,
  onLoad,
  onLoadContract,
  onPositionAction,
}: {
  positions: PositionRow[];
  orders: OrderRow[];
  onLoad: (symbol: string, ownChart: boolean) => void;
  onLoadContract: (contract: ContractTarget, ownChart: boolean) => void;
  onPositionAction: (action: PositionAction) => void;
}) {
  // The holding whose menu a right click opened, and where
  const [menu, setMenu] = useState<{ row: PositionRow; x: number; y: number } | null>(null);
  return (
    <div className="account-table-scroll" role="region" aria-label="Positions">
      <table className="account-table">
        <caption>Positions</caption>
        <thead>
          <tr>
            <th>Symbol</th>
            <th className="num account-col-shaded">Qty</th>
            <th className="num">Avg Price</th>
            <th className="num account-col-shaded">Cost</th>
            <th className="num">Mkt Value</th>
            <th className="num">Unrealized (%)</th>
            <th className="num">Realized (%)</th>
            <th aria-label="Close"></th>
          </tr>
        </thead>
        <tbody>
          {sortPositions(positions).map((row) => (
            <InstrumentRow
              key={row.id}
              instrument={row}
              onLoad={onLoad}
              target={positionTarget(row)}
              onLoadContract={onLoadContract}
              onContextMenu={(event) => {
                event.preventDefault();
                setMenu({ row, x: event.clientX, y: event.clientY });
              }}
            >
              <td className="num account-col-shaded">{formatQty(row.qty)}</td>
              <td className="num">{formatAmount(row.avg_price)}</td>
              <td className="num account-col-shaded">{formatAmount(row.cost)}</td>
              <td className="num">{formatAmount(row.market_value)}</td>
              <Pnl amount={row.unrealized} percent={row.unrealized_pct} />
              <Pnl amount={row.realized} percent={row.realized_pct} />
              <td className="account-close">
                {(["Close", "Close Half"] as const).map((label) => (
                  <button
                    key={label}
                    type="button"
                    title={`${label} ${instrumentName(row)}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      onPositionAction({ row, kind: label === "Close Half" ? "half" : "close" });
                    }}
                  >
                    {label}
                  </button>
                ))}
                {(["stop", "trail"] as const).map((kind) => {
                  const label = kind === "stop" ? "BE Stop" : "BE Trail";
                  const reason = breakEvenDisabled(row, orders);
                  return (
                    <button
                      key={kind}
                      type="button"
                      disabled={reason !== null}
                      title={reason ?? `${label} ${instrumentName(row)}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        onPositionAction({ row, kind: kind === "stop" ? "be-stop" : "be-trail" });
                      }}
                    >
                      {label}
                    </button>
                  );
                })}
                <button
                  type="button"
                  title={`Create a stop loss and a take profit on ${instrumentName(row)}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    onPositionAction({ row, kind: "bracket" });
                  }}
                >
                  Bracket
                </button>
              </td>
            </InstrumentRow>
          ))}
        </tbody>
      </table>
      {menu && (
        <PositionMenu
          row={menu.row}
          orders={orders}
          at={menu}
          onAction={onPositionAction}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
}

const TAB_NAMES: Record<ActivityTab, string> = {
  orders: "Orders",
  summary: "Summary",
};

// The right panel: tabs over what's alive (orders) and what was done today (summary)
function ActivityPanel({
  account,
  tab,
  onTab,
  onLoad,
  onLoadContract,
  onClosing,
}: {
  account: Extract<AccountMessage, { available: true }>;
  tab: ActivityTab;
  onTab: (tab: ActivityTab) => void;
  onLoad: (symbol: string, ownChart: boolean) => void;
  onLoadContract: (contract: ContractTarget, ownChart: boolean) => void;
  onClosing: (open: boolean) => void;
}) {
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const step =
      event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const next =
      ACTIVITY_TABS[
        (ACTIVITY_TABS.indexOf(tab) + step + ACTIVITY_TABS.length) %
          ACTIVITY_TABS.length
      ];
    onTab(next);
    document.getElementById(`activity-tab-${next}`)?.focus();
  };
  return (
    <div className="account-activity">
      <div
        className="account-tabs"
        role="tablist"
        aria-label="Activity"
        onKeyDown={move}
      >
        {ACTIVITY_TABS.map((name) => (
          <button
            key={name}
            type="button"
            role="tab"
            id={`activity-tab-${name}`}
            aria-selected={tab === name}
            aria-controls="activity-panel"
            tabIndex={tab === name ? 0 : -1}
            className="account-tab"
            onClick={() => onTab(name)}
          >
            {TAB_NAMES[name]}
            {name === "orders" && (
              <span
                className="account-tab-count"
                data-empty={account.orders.length === 0 || undefined}
                aria-label={`${account.orders.length} open ${
                  account.orders.length === 1 ? "order" : "orders"
                }`}
              >
                {account.orders.length}
              </span>
            )}
          </button>
        ))}
      </div>
      <div
        id="activity-panel"
        role="tabpanel"
        aria-labelledby={`activity-tab-${tab}`}
        className="account-activity-body"
      >
        {tab === "orders" ? (
          <OrdersTable
            account={account}
            onLoad={onLoad}
            onLoadContract={onLoadContract}
            onClosing={onClosing}
          />
        ) : (
          <TradesSummaryTable
            trades={account.trades}
            onLoad={onLoad}
            onLoadContract={onLoadContract}
          />
        )}
      </div>
    </div>
  );
}

function TradesSummaryTable({
  trades,
  onLoad,
  onLoadContract,
}: {
  trades: TradeSummaryRow[];
  onLoad: (symbol: string, ownChart: boolean) => void;
  onLoadContract: (contract: ContractTarget, ownChart: boolean) => void;
}) {
  return (
    <div
      className="account-table-scroll"
      role="region"
      aria-label="Today's trades"
    >
      <table className="account-table">
        <caption>Today's trades</caption>
        <thead>
          <tr>
            <th>Symbol</th>
            <th className="num">Buys</th>
            <th className="num">Sells</th>
            <th className="num">Net</th>
            <th className="num">Avg (BOT)</th>
            <th className="num">Avg (SLD)</th>
            <th className="num">Realized P&amp;L</th>
          </tr>
        </thead>
        <tbody>
          {sortTrades(trades).map((row) => (
            <InstrumentRow
              key={row.id}
              instrument={row}
              onLoad={onLoad}
              target={tradeTarget(row)}
              onLoadContract={onLoadContract}
            >
              <td className="num account-cell-buy">{formatQty(row.buys)}</td>
              <td className="num account-cell-sell">{formatQty(row.sells)}</td>
              <td className={`num account-cell-net-${netTone(row.net)}`}>
                {formatQty(row.net)}
              </td>
              <td className="num">{formatAvgPrice(row.avg_buy)}</td>
              <td className="num">{formatAvgPrice(row.avg_sell)}</td>
              <td className={`num account-cell-pnl-${pnlTone(row.realized)}`}>
                {formatPnlParts(row.realized, null).amount}
              </td>
            </InstrumentRow>
          ))}
        </tbody>
      </table>
      {trades.length === 0 && (
        <p className="account-note account-empty">No trades today</p>
      )}
    </div>
  );
}

function OrdersTable({
  account,
  onLoad,
  onLoadContract,
  onClosing,
}: {
  account: Extract<AccountMessage, { available: true }>;
  onLoad: (symbol: string, ownChart: boolean) => void;
  onLoadContract: (contract: ContractTarget, ownChart: boolean) => void;
  onClosing: (open: boolean) => void;
}) {
  const { orders } = account;
  // The order whose quantity is being changed (ADR 0019)
  const [resizingId, setResizingId] = useState<number | null>(null);
  const resizing = resizingId === null ? null : resizeOf(resizingId, account);
  // Gone meanwhile (filled or cancelled): nothing left to ask about
  if (resizingId !== null && resizing === null) setResizingId(null);
  // The orders being cancelled (a leg's Bracket together) until the dialog is answered
  const [cancelling, setCancelling] = useState<OrderRow[] | null>(null);
  const isCancelling = cancelling !== null || resizing !== null;
  useEffect(() => {
    onClosing(isCancelling);
    return () => onClosing(false);
  }, [isCancelling, onClosing]);

  const cancelButton = (rows: OrderRow[]) => {
    const label = rows.length > 1 ? "Cancel Bracket" : "Cancel";
    return (
      <td className="account-close">
        <button
          type="button"
          title={`${label} ${instrumentName(rows[0])}`}
          aria-label={`${label} ${instrumentName(rows[0])}`}
          onClick={(event) => {
            event.stopPropagation();
            setCancelling(rows);
          }}
        >
          {label}
        </button>
      </td>
    );
  };

  // TWS's tree connector and flag in front of a Bracket leg's symbol
  const legIcon = (row: OrderRow, group: OrderRow[], inBracket: boolean) => {
    const kind = legKind(row, inBracket);
    if (kind === null) return null;
    const last = group[group.length - 1] === row;
    const title = kind === "profit" ? "Profit taker" : "Stop loss";
    return (
      <>
        <span className="account-leg-tree" aria-hidden="true">
          {last ? "└" : "├"}
        </span>
        <svg
          className={`account-leg-flag account-leg-flag-${kind}`}
          viewBox="0 0 16 10"
          role="img"
          aria-label={title}
        >
          <title>{title}</title>
          <path d="M0 5 L5 0 H16 V10 H5 Z" />
        </svg>
      </>
    );
  };

  const orderRow = (row: OrderRow, group: OrderRow[], inBracket: boolean) => (
    <InstrumentRow
      key={row.id}
      instrument={row}
      onLoad={onLoad}
      target={orderTarget(row)}
      onLoadContract={onLoadContract}
      className={
        inBracket
          ? row === group[group.length - 1]
            ? "account-bracket-leg account-bracket-end"
            : "account-bracket-leg"
          : undefined
      }
      icon={legIcon(row, group, inBracket)}
    >
      <td>
        <span className={`account-tag account-tag-${sideTone(row.side)}`}>
          {row.side}
        </span>
      </td>
      <td className="num">
        {row.resizable && !account.stale ? (
          <button
            type="button"
            className="account-qty"
            title="Change quantity"
            aria-label={`Change quantity of ${instrumentName(row)}, ${formatQty(row.qty)}`}
            onClick={(event) => {
              event.stopPropagation();
              setResizingId(row.id);
            }}
          >
            {formatQty(row.qty)}
          </button>
        ) : (
          formatQty(row.qty)
        )}
      </td>
      <td>
        <span className={`account-tag account-tag-${typeTone(row.type)}`}>
          {row.type}
        </span>
      </td>
      <td className="num">{orderPrice(row)}</td>
      <td>{row.tif}</td>
      <td>{row.status}</td>
      {cancelButton(group)}
    </InstrumentRow>
  );

  return (
    <div
      className="account-table-scroll"
      role="region"
      aria-label="Open orders"
    >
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
            <th aria-label="Cancel"></th>
          </tr>
        </thead>
        <tbody>
          {groupOrders(orders).flatMap((item) =>
            item.kind === "single"
              ? [orderRow(item.row, [item.row], false)]
              : [
                  <tr
                    key={`bracket-${item.key}`}
                    className="account-bracket-head"
                  >
                    <th scope="rowgroup" colSpan={7}>
                      Bracket · {instrumentName(item.rows[0])}
                      <span className="account-bracket-prices">
                        {bracketSummary(item.rows)}
                      </span>
                    </th>
                    {cancelButton(item.rows)}
                  </tr>,
                  ...item.rows.map((row) => orderRow(row, item.rows, true)),
                ],
          )}
        </tbody>
      </table>
      {resizing && (
        <QuantityDialog
          resize={resizing}
          mode={account.mode}
          onDone={() => setResizingId(null)}
          onCancel={() => setResizingId(null)}
        />
      )}
      {cancelling && (
        <CancelOrderDialog
          rows={cancelling}
          onDone={() => setCancelling(null)}
          onCancel={() => setCancelling(null)}
        />
      )}
    </div>
  );
}
