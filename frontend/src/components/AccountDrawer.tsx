import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import type { ContractTarget } from "../contractChart.ts";
import { InstrumentRow, PnlText } from "./accountRows.tsx";
import { PositionsPanel } from "./PositionsPanel.tsx";
import { ContractText } from "./ContractText.tsx";
import type { PnlFlash } from "../pnlFlash.ts";
import type { PositionTabs } from "../positionTabs.ts";
import {
  accountNotices,
  limitParts,
  type TradingLimits,
  accountSummary,
  type PositionAction,
  clampDrawerHeight,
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
  orderType,
  pnlTone,
  orderTarget,
  tradeTarget,
  sideTone,
  sortTrades,
  orderTone,
  ACTIVITY_TABS,
  type ActivityTab,
  type DrawerState,
  type PnlTone,
} from "../account.ts";
import { ACCOUNT, JOURNAL } from "../shortcut.ts";
import { brakeTexts } from "../brake.ts";
import type {
  AccountMessage,
  BrakeMessage,
  OrderRow,
  TradeSummaryRow,
} from "../types.ts";
import { CancelBracketGlyph, CancelGlyph, ChevronGlyph } from "./icons.tsx";
import { resizeOf } from "../orderQuantity.ts";
import { QuantityDialog } from "./QuantityDialog.tsx";
import { CancelOrderDialog } from "./CancelOrderDialog.tsx";

type Props = {
  // As last heard; null before the backend has any
  account: AccountMessage | null;
  // The steps of P&L just reached (spec 81), lit on their holdings' rows
  pnlFlashes: readonly PnlFlash[];
  state: DrawerState;
  // The trading limits in effect; null until the backend has said
  limits: TradingLimits | null;
  // The day against the Trading Brake's rules; null until the backend has said
  brake: BrakeMessage | null;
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
  // The tabs the holdings are sorted into (spec 54)
  positionTabs: PositionTabs;
  onPositionTabs: (change: (before: PositionTabs) => PositionTabs) => void;
  // Whether the question to close one of them is open, likewise
  onTabDialog: (open: boolean) => void;
  // A holding's Close, Close Half or BE button clicked: App opens its dialog
  // The Managed Trails (spec 74)
  trails: readonly { con_id: number }[];
  onPositionAction: (action: PositionAction) => void;
  // The Summary tab's Journal button
  onJournal: () => void;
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
  pnlFlashes,
  state,
  limits,
  brake,
  onToggle,
  onHeight,
  onTab,
  onLoad,
  onLoadContract,
  onClosing,
  onPositionAction,
  trails,
  positionTabs,
  onPositionTabs,
  onTabDialog,
  onJournal,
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
          <AccountHeader account={account} limits={limits} brake={brake} />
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
            <PositionsPanel
              positions={account.positions}
              pnlFlashes={pnlFlashes}
              orders={account.orders}
              trails={trails}
              tabs={positionTabs}
              onTabs={onPositionTabs}
              onDialog={onTabDialog}
              onLoad={onLoad}
              onLoadContract={onLoadContract}
              onPositionAction={onPositionAction}
            />
            <ActivityPanel
              onJournal={onJournal}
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
  brake,
}: {
  account: AccountMessage | null;
  limits: TradingLimits | null;
  brake: BrakeMessage | null;
}) {
  if (account === null || !account.available) {
    return (
      <p className="account-note account-bar-fill">{accountSummary(account)}</p>
    );
  }
  const tone = pnlTone(account.daily_pnl);
  const { losses, opens, paused } = brakeTexts(brake);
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
        {paused !== null && (
          <Field
            label="Paused until"
            tone="negative"
            title="A losing streak: no Open is sent until then. Closes are"
          >
            {paused}
          </Field>
        )}
        <Field
          label="Losses in a row"
          title="Today's, in the whole account, of those that pause the Opens"
        >
          {losses}
        </Field>
        <Field
          label="Opens"
          title="Orders that entered something today, in the whole account, of the most allowed. A waiting entry holds a place"
        >
          {opens}
        </Field>
        <Field
          label="Shares budget"
          title="What a share order spends when no quantity is typed (the most it spends, with a Risk % set): a percent of cash"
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
  onJournal,
}: {
  account: Extract<AccountMessage, { available: true }>;
  tab: ActivityTab;
  onTab: (tab: ActivityTab) => void;
  onLoad: (symbol: string, ownChart: boolean) => void;
  onLoadContract: (contract: ContractTarget, ownChart: boolean) => void;
  onClosing: (open: boolean) => void;
  onJournal: () => void;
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
      <div className="account-activity-head">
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
        {tab === "summary" && (
          <button
            type="button"
            className="account-journal"
            aria-keyshortcuts={JOURNAL.keys}
            title={`Trading journal · ${JOURNAL.hint}`}
            onClick={onJournal}
          >
            Journal
          </button>
        )}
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
          {rows.length > 1 ? <CancelBracketGlyph /> : <CancelGlyph />}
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
        <span className={`account-tag account-tag-${orderTone(row)}`}>
          {orderType(row)}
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
                      Bracket · <ContractText text={instrumentName(item.rows[0])} />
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
