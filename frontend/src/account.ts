// The account drawer's model (spec 21), pure but for keeping its state

import type {
  AccountMessage,
  BreakEvenPreview,
  Instrument,
  OrderRow,
  PositionRow,
  TradeSummaryRow,
} from "./types.ts";
import { monthName, isContinuous } from "./futures.ts";
import { prefs } from "./prefs.ts";
import type { Session } from "./marketStatus.ts";
import type { Values } from "./settings.ts";
import type { ContractTarget } from "./contractChart.ts";

// A true minus, as the drawings' labels have
const MINUS = "−";

const WHOLE = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const CENTS = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

// Rounded to what's shown, so a loss too small to show has no minus
function cents(value: number): number {
  return Math.round(value * 100) / 100;
}

/** A balance in whole dollars (`$2,576`); `--` where IB sent none, never `$0`. */
export function formatMoney(value: number | null): string {
  if (value === null) return "--";
  const rounded = Math.round(Math.abs(value));
  return `${value < 0 && rounded > 0 ? MINUS : ""}$${WHOLE.format(rounded)}`;
}

/**
 * A P&L signed with two decimals and its % of the equity the day started
 * with, `+$25.76 (1.01%)`; the amount alone while the % is unknown, `--`
 * where IB sent no P&L.
 */
export function formatPnl(
  amount: number | null,
  percent: number | null,
): string {
  const parts = formatPnlParts(amount, percent);
  return parts.percent === null
    ? parts.amount
    : `${parts.amount} ${parts.percent}`;
}

/** `formatPnl` in two: the amount and, once known, its parenthesised %. */
export function formatPnlParts(
  amount: number | null,
  percent: number | null,
): { amount: string; percent: string | null } {
  if (amount === null) return { amount: "--", percent: null };
  const sign = (value: number) => (cents(value) < 0 ? MINUS : "+");
  const shown = `${sign(amount)}$${CENTS.format(Math.abs(amount))}`;
  if (percent === null) return { amount: shown, percent: null };
  const percentSign = cents(percent) < 0 ? MINUS : "";
  return {
    amount: shown,
    percent: `(${percentSign}${CENTS.format(Math.abs(percent))}%)`,
  };
}

/** A step of P&L, signed and with no more decimals than it has: `+7.5%`, `−10%`. */
export function formatPnlStep(percent: number): string {
  return `${percent < 0 ? MINUS : "+"}${formatPercent(Math.abs(percent))}`;
}

export type SideTone = "buy" | "sell" | "other";
export type TypeTone = "market" | "limit" | "stop" | "other";

/** What colors an order's side (IB's `BUY` / `SELL`). */
export function sideTone(side: string): SideTone {
  const upper = side.trim().toUpperCase();
  return upper === "BUY" ? "buy" : upper === "SELL" ? "sell" : "other";
}

/** What colors an order's type: market, limit, a stop kind (`STP`, `STP LMT`, `TRAIL`…) or none. */
export function typeTone(type: string): TypeTone {
  const upper = type.trim().toUpperCase();
  if (upper === "MKT") return "market";
  if (upper === "LMT") return "limit";
  if (upper.startsWith("STP") || upper.startsWith("TRAIL")) return "stop";
  return "other";
}

export type PnlTone = "positive" | "negative" | "neutral";

/** What colors a P&L: nothing for zero as shown, or unknown. */
export function pnlTone(amount: number | null): PnlTone {
  if (amount === null) return "neutral";
  const shown = cents(amount);
  return shown > 0 ? "positive" : shown < 0 ? "negative" : "neutral";
}

/** An amount in dollars and cents (`$690.00`); `--` where IB sent none. */
export function formatAmount(value: number | null): string {
  if (value === null) return "--";
  const rounded = cents(value);
  return `${rounded < 0 ? MINUS : ""}$${CENTS.format(Math.abs(rounded))}`;
}

/** A quantity in whole units, a short one with a minus: `10`, `−2`. */
export function formatQty(qty: number): string {
  const rounded = Math.round(qty);
  return `${rounded < 0 ? MINUS : ""}${WHOLE.format(Math.abs(rounded))}`;
}

/** A price of an order, two decimals. */
export function formatPrice(price: number): string {
  return CENTS.format(price);
}

// As many decimals as the price has, two at least: a future's tick can be finer than a cent
const TICKED = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 10,
});

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** An option's expiry as IB writes it (`20261106`) as `06 Nov 26`; as it is if it isn't one. */
function expiryName(expiry: string): string {
  const match = /^(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(expiry);
  const month = match ? MONTHS[Number(match[3]) - 1] : undefined;
  return match && month ? `${match[4]} ${month} ${match[2]}` : expiry;
}

/** What a holding or an order is of: `SPY`, an option as `SPY 06 Nov 26 650 C`, or a future's month as `MNQ Dec26`. */
export function instrumentName(instrument: Instrument): string {
  const { symbol, expiry, strike, right, contract_month } = instrument;
  if (instrument.sec_type === "FUT" && contract_month) return `${symbol} ${monthName(contract_month)}`;
  if (instrument.sec_type !== "OPT" || !expiry || strike === null || !right)
    return symbol;
  return `${symbol} ${expiryName(expiry)} ${strike} ${right}`;
}

/**
 * Whether a holding or an order is of what a ticker's chart shows: the
 * ticker's shares, or, on a continuous future's chart, the month it follows
 * (spec 72), never another month's.
 */
export function onTickerChart(
  row: Pick<PositionRow, "sec_type" | "symbol" | "underlying" | "followed">,
  symbol: string,
): boolean {
  if (isContinuous(symbol)) return row.sec_type === "FUT" && row.followed === true && row.underlying === symbol;
  return row.sec_type === "STK" && row.symbol === symbol;
}

/** The ticker a row loads in the chart, none for what isn't one (a future). */
export function rowTicker(instrument: Instrument): string | null {
  return instrument.underlying;
}

/**
 * The holding of the active chart (the shortcuts' target): the position of
 * the contract it shows, else the shares of its ticker. Null with no fresh
 * account or nothing held.
 */
export function heldPosition(
  account: AccountMessage | null,
  contract: { conId: number } | null,
  symbol: string,
): PositionRow | null {
  if (!account?.available || account.stale) return null;
  const held =
    contract !== null
      ? account.positions.find((p) => p.id === contract.conId)
      : account.positions.find((p) => onTickerChart(p, symbol));
  return held && held.qty !== 0 ? held : null;
}

/**
 * What a position row focuses or opens (spec 31): an option's own
 * contract, any other row's ticker, none for what has no ticker (a future).
 */
export type RowTarget =
  | { kind: 'ticker'; symbol: string }
  | { kind: 'contract'; contract: ContractTarget }

export function positionTarget(position: PositionRow): RowTarget | null {
  const symbol = rowTicker(position)
  if (symbol === null) return null
  if (position.sec_type !== 'OPT') return { kind: 'ticker', symbol }
  return {
    kind: 'contract',
    contract: {
      conId: position.id,
      name: instrumentName(position),
      symbol,
    },
  }
}

/**
 * What a Summary row (today's trades) loads: as a position's, an option's own
 * contract.
 */
export function tradeTarget(trade: Instrument & { id: number }): RowTarget | null {
  const symbol = rowTicker(trade)
  if (symbol === null) return null
  if (trade.sec_type !== 'OPT') return { kind: 'ticker', symbol }
  return {
    kind: 'contract',
    contract: {
      conId: trade.id,
      name: instrumentName(trade),
      symbol,
    },
  }
}

/**
 * What an Orders row loads: as a position's, an option's own contract.
 */
export function orderTarget(order: OrderRow): RowTarget | null {
  const symbol = rowTicker(order)
  if (symbol === null) return null
  if (order.sec_type !== 'OPT') return { kind: 'ticker', symbol }
  return {
    kind: 'contract',
    contract: {
      conId: order.con_id,
      name: instrumentName(order),
      symbol,
    },
  }
}

/** Holdings from the largest market value down, one with none last. */
export function sortPositions(positions: PositionRow[]): PositionRow[] {
  const value = (row: PositionRow) => row.market_value ?? -Infinity;
  return [...positions].sort((a, b) => value(b) - value(a));
}

/** What a close of `percent` of a holding sends (100: all, 50: Close Half): the side and how many, rounded up. */
export function closeOrder(
  position: PositionRow,
  percent: number,
): { action: "BUY" | "SELL"; quantity: number } {
  const size = Math.abs(Math.round(position.qty));
  return {
    action: position.qty > 0 ? "SELL" : "BUY",
    // Multiplied first, as the backend does: 10 × 0.3 isn't 3 in floating point
    quantity: Math.ceil((size * percent) / 100),
  };
}

/**
 * How a holding closes: at market, or for shares in the pre-market and the
 * post-market, where IB works no market order, at a limit (spec 66).
 */
export function closesAt(position: PositionRow, session: Session): "market" | "limit" {
  return position.sec_type === "STK" && (session === "pre" || session === "post") ? "limit" : "market";
}

/** The close dialog's question, with the quantity that will close. */
export function closeQuestion(
  position: PositionRow,
  percent: number,
  at: "market" | "limit" = "market",
): string {
  const how = at === "market" ? "at market" : "at a limit";
  const { action, quantity } = closeOrder(position, percent);
  const size = Math.abs(Math.round(position.qty));
  const name = instrumentName(position);
  if (quantity === size) return `Close ${size} ${name} ${how}?`;
  return `${closeLabel(position, percent)}: ${action.toLowerCase()} ${quantity} of ${size} ${name} ${how}?`;
}

/** What the close is called: plain "Close" when rounding takes the whole holding. */
export function closeLabel(position: PositionRow, percent: number): string {
  if (closeOrder(position, percent).quantity === Math.abs(Math.round(position.qty))) return "Close";
  return percent === 50 ? "Close Half" : `Close ${percent}%`;
}

export type BreakEvenKind = "stop" | "trail";

/** What a holding's button, or a shortcut, asks: a dialog for the holding opens in App. */
export type PositionAction =
  | { row: PositionRow; kind: "close" | "half" | "be-stop" | "be-trail" }
  // No dialog: a pending Bracket on its chart (spec 55)
  | { row: PositionRow; kind: "bracket" };

/**
 * Why BE Stop and BE Trail are disabled on a holding, null if they are not.
 * Already trailing: the account has a TRAIL of this connection on its closing
 * side. Not in profit yet: the P&L is not positive. The backend decides again
 * (a tick past the break-even, with the last price) on the preview and the send.
 */
export function breakEvenDisabled(position: PositionRow, orders: OrderRow[]): string | null {
  const closing = position.qty > 0 ? "SELL" : "BUY";
  const same = (order: OrderRow) =>
    // Two months of a future share everything else
    (position.sec_type !== "FUT" || order.con_id === position.id) &&
    order.sec_type === position.sec_type &&
    order.symbol === position.symbol &&
    order.expiry === position.expiry &&
    order.strike === position.strike &&
    order.right === position.right;
  const trailing = orders.some(
    (order) => order.type === "TRAIL" && order.modifiable && order.side === closing && same(order),
  );
  if (trailing) return "Already trailing";
  if (position.unrealized !== null && position.unrealized <= 0) return "Not in profit yet";
  return null;
}

/** `breakEvenDisabled` for BE Trail, which a Managed Trail on the holding disables too. */
export function breakEvenTrailDisabled(
  position: PositionRow,
  orders: OrderRow[],
  trails: readonly { con_id: number }[],
): string | null {
  if (trails.some((trail) => trail.con_id === position.id)) return "Already trailing";
  return breakEvenDisabled(position, orders);
}

/** The BE Stop / BE Trail dialog's question. */
export function breakEvenQuestion(kind: BreakEvenKind, position: PositionRow): string {
  const size = Math.abs(Math.round(position.qty));
  const name = instrumentName(position);
  return kind === "stop"
    ? `BE Stop: protect ${size} ${name} at its break-even?`
    : `BE Trail: trail ${size} ${name} from its break-even?`;
}

/**
 * What the dialog shows of the backend's preview: the lines of what will be
 * done, or the refusal (the preview's reason) with none.
 */
export function breakEvenPlan(
  kind: BreakEvenKind,
  preview: BreakEvenPreview,
): { lines: string[]; refusal: string | null } {
  if (!preview.eligible) return { lines: [], refusal: preview.reason ?? "Refused" };
  const price = TICKED.format(preview.break_even);
  const lines = [`Break-even ${price}`];
  if (kind === "stop") {
    const does = { move: "Move stop to", replace: "Replace its stop with one at", create: "Create stop at" };
    lines.push(`${does[preview.action ?? "create"]} ${price}`);
    if (preview.uncovered)
      lines.push(`${preview.uncovered} of ${Math.abs(preview.quantity)} stay without a stop`);
  } else {
    lines.push(`Trail from ${price}, ${TICKED.format(preview.distance ?? 0)} behind`);
    if (preview.take_profit_kept) lines.push("The take profit stays");
    if (preview.uncovered)
      lines.push(
        `${preview.uncovered} of ${Math.abs(preview.quantity)} stay without a ${preview.managed ? "stop" : "trailing stop"}`,
      );
  }
  if (preview.replaces_underlying?.length || preview.drops_targets?.length)
    lines.push(`Replaces the ${underlyingStopsAt(preview.replaces_underlying ?? [], preview.drops_targets)}`);
  const resent = resendLine(preview.resends);
  if (resent) lines.push(resent);
  if (preview.note) lines.push(preview.note);
  return { lines, refusal: null };
}

/**
 * Underlying stops by the underlying's prices: `underlying stop at 396.00`, `underlying stops at 396.00 and 394.00`,
 * with the targets that go with them (`underlying stop at 396.00 and its target at 402.00`), or targets
 * with no stop (`underlying take profit at 402.00`).
 */
export function underlyingStopsAt(prices: readonly number[], targets: readonly number[] = []): string {
  const at = (values: readonly number[]) => values.map(formatPrice).join(" and ");
  if (prices.length === 0 && targets.length > 0) return `underlying take profit at ${at(targets)}`;
  const stops = `underlying stop${prices.length === 1 ? "" : "s"} at ${at(prices)}`;
  if (targets.length === 0) return stops;
  return `${stops} and ${targets.length === 1 ? "its target" : "their targets"} at ${at(targets)}`;
}

/**
 * The line that says which of the holding's orders are cancelled and sent
 * again in the new order's OCA group (spec 38: IB never revises a live
 * order's group), from a preview's `resends`; null with none.
 */
export function resendLine(resends: string[] | undefined): string | null {
  if (!resends?.length) return null;
  return `The ${resentNames(resends)} ${resends.length === 1 ? "is" : "are"} resent`;
}

/** The orders of a preview's `resends` in words: `stop and the trailing stop`, `stops`. */
export function resentNames(resends: string[]): string {
  const counts = new Map<string, number>();
  for (const kind of resends) counts.set(kind, (counts.get(kind) ?? 0) + 1);
  return [...counts].map(([kind, n]) => (n === 1 ? kind : `${kind}s`)).join(" and the ");
}

/** Orders from the newest, IB's permanent ids growing with time. */
export function sortOrders(orders: OrderRow[]): OrderRow[] {
  return [...orders].sort((a, b) => b.id - a.id);
}

/** What the orders panel lists: an order on its own, or a Bracket's orders together. */
export type OrderItem =
  | { kind: "single"; row: OrderRow }
  | {
      kind: "bracket";
      // The Bracket's parent id, which names the group
      key: number;
      // The parent, while it still rests; its legs follow it
      rows: OrderRow[];
    };

/**
 * The orders with the legs of a Bracket (its stop loss and take profit, which
 * share their parent's id) grouped, with the parent if it still rests. A leg
 * left alone, its parent filled and its sibling gone, is a plain order. Newest
 * first by each group's newest order.
 */
export function groupOrders(orders: OrderRow[]): OrderItem[] {
  const legs = new Map<number, OrderRow[]>();
  for (const row of orders) {
    if (row.parent_id === null) continue;
    legs.set(row.parent_id, [...(legs.get(row.parent_id) ?? []), row]);
  }
  // Orders with no parent that share an OCA group: a Bracket put on a holding (spec 45)
  const grouped = new Map<string, OrderRow[]>();
  for (const row of orders) {
    if (row.parent_id !== null || !row.oca_group) continue;
    const key = `${row.con_id}|${row.oca_group}`;
    grouped.set(key, [...(grouped.get(key) ?? []), row]);
  }
  const pairs = new Set<OrderRow>();
  const items: OrderItem[] = [];
  for (const rows of grouped.values()) {
    if (rows.length < 2 || rows.some((row) => legs.has(row.order_id))) continue;
    rows.forEach((row) => pairs.add(row));
    const ordered = sortOrders(rows).reverse();
    items.push({ kind: "bracket", key: ordered[0].id, rows: ordered });
  }
  for (const row of orders) {
    if (row.parent_id !== null || pairs.has(row)) continue;
    const children = legs.get(row.order_id);
    if (row.order_id !== 0 && children) {
      items.push({ kind: "bracket", key: row.order_id, rows: [row, ...sortOrders(children).reverse()] });
      legs.delete(row.order_id);
    } else {
      items.push({ kind: "single", row });
    }
  }
  // The parents that are gone (filled)
  for (const [key, children] of legs) {
    if (children.length > 1) {
      items.push({ kind: "bracket", key, rows: sortOrders(children).reverse() });
    } else {
      items.push({ kind: "single", row: children[0] });
    }
  }
  const newest = (item: OrderItem) =>
    item.kind === "single" ? item.row.id : Math.max(...item.rows.map((row) => row.id));
  return items.sort((a, b) => newest(b) - newest(a));
}

export type LegKind = "profit" | "stop";

/** Whether an order is a stop: plain, or the stop limit it is outside regular hours (spec 66). */
export function isStop(type: string): boolean {
  return type === "STP" || type === "STP LMT";
}

/** Whether an order is a stop: by its type, or at a price of its underlying (spec 69). */
export function isStopOrder(order: OrderRow): boolean {
  if (order.underlying_stop) return order.underlying_stop.price !== null;
  return isStop(order.type);
}

/** Whether an order is an option's take profit at a price of its underlying, with no stop (spec 76). */
export function isTargetAlone(order: OrderRow): boolean {
  return order.underlying_stop != null && order.underlying_stop.price === null;
}

/** What colors an order's type in the orders list. */
export function orderTone(order: OrderRow): TypeTone {
  if (isTargetAlone(order)) return typeTone("LMT");
  return isStopOrder(order) ? "stop" : typeTone(order.type);
}

/** What the orders list calls an order's type: IB's, but for an Underlying stop, whose own is any market order's. */
export function orderType(order: OrderRow): string {
  if (isTargetAlone(order)) return "Take profit";
  return order.underlying_stop ? "Stop" : order.type;
}

/**
 * A Bracket leg's icon, as TWS shows its Profit Taker and Stop Loss: a take
 * profit (`LMT`) or a stop loss (`STP`, `STP LMT`, or a `TRAIL` of a Bracket put on a
 * holding) of a Bracket, which has a parent or is listed in a group of
 * `inBracket`; none for any other order.
 */
export function legKind(row: OrderRow, inBracket = false): LegKind | null {
  if (row.parent_id === null && !inBracket) return null;
  if (row.type === "LMT" || isTargetAlone(row)) return "profit";
  if (isStopOrder(row) || (row.type === "TRAIL" && row.parent_id === null)) return "stop";
  return null;
}

/** A Bracket's header: its take profit and stop loss (`TP 650.00 · SL 640.00`). */
export function bracketSummary(rows: OrderRow[]): string {
  const parts: string[] = [];
  // With no parent among the rows they are all legs (a Bracket put on a holding)
  const leg = (row: OrderRow) => row.parent_id !== null || rows.every((other) => other.parent_id === null);
  const target = rows.find((row) => leg(row) && row.limit !== null);
  const stop = rows.find((row) => leg(row) && (row.stop !== null || (row.underlying_stop && !isTargetAlone(row))));
  if (target?.limit != null) parts.push(`TP ${formatPrice(target.limit)}`);
  if (stop?.stop != null) parts.push(`SL ${formatPrice(stop.stop)}`);
  else if (stop) parts.push(`SL ${orderPrice(stop)}`);
  return parts.join(" · ");
}

/** The cancel dialog's question. */
export function cancelQuestion(rows: OrderRow[], target = false): string {
  const name = instrumentName(rows[0]);
  if (target) return `Remove the target of the underlying stop on ${name}?`;
  if (rows.some((row) => row.drawing_id)) return `Cancel the waiting entry on ${name}?`;
  if (rows.length === 1 && rows[0].underlying_stop) return `Cancel the ${orderName(rows[0])} on ${name}?`;
  return rows.length > 1
    ? `Cancel the Bracket on ${name}?`
    : `Cancel the ${rows[0].type} ${rows[0].side.toLowerCase()} order on ${name}?`;
}

/** An average price per share, two decimals; `--` for a side with no trades. */
export function formatAvgPrice(price: number | null): string {
  return price === null ? "--" : formatPrice(price);
}

/** Today's trades by instrument, as IB lists them: by name. */
export function sortTrades(trades: TradeSummaryRow[]): TradeSummaryRow[] {
  return [...trades].sort((a, b) =>
    instrumentName(a).localeCompare(instrumentName(b)),
  );
}

/** What tints the Net cell: long, short, or flat. */
export type PositionDirection = "bullish" | "bearish";

/**
 * Which way a holding bets, for its symbol's color: shares bought, calls
 * bought and puts sold gain with a rise; the opposite ones with a fall. Null
 * with nothing held.
 */
export function positionDirection(position: PositionRow): PositionDirection | null {
  if (position.qty === 0) return null;
  const put = position.sec_type === "OPT" && position.right === "P";
  return (position.qty < 0) === put ? "bullish" : "bearish";
}

export type NetTone = "long" | "short" | "flat";

export function netTone(net: number): NetTone {
  const shown = Math.round(net);
  return shown > 0 ? "long" : shown < 0 ? "short" : "flat";
}

/**
 * What an order asks: its limit, its stop, or the stop and then the limit of
 * a stop-limit (`649.00 / 648.50`); `--` for a type with neither (market). A
 * trailing stop adds how far it trails (`1.74 (trail 0.25)`, `trail 2%` until
 * IB has worked out its stop). An Underlying stop's is the underlying's
 * (`TSLA ≤ 396.00`), its target's too (`TSLA ≤ 396.00 · TP ≥ 402.00`).
 */
export function orderPrice(order: OrderRow): string {
  const watched = order.underlying_stop;
  const written = order.sec_type === "FUT" ? (price: number) => TICKED.format(price) : formatPrice;
  if (watched) {
    const side = watched.above ? "≤" : "≥";
    if (watched.price === null) return `${order.symbol} ${side} ${formatPrice(watched.target!)}`;
    const stop = `${order.symbol} ${watched.above ? "≥" : "≤"} ${formatPrice(watched.price)}`;
    if (watched.target === undefined) return stop;
    return `${stop} · TP ${side} ${formatPrice(watched.target)}`;
  }
  const prices = [order.stop, order.limit].filter(
    (price): price is number => price !== null,
  );
  const trail =
    order.trail_amount !== null
      ? `trail ${written(order.trail_amount)}`
      : order.trail_percent !== null
        ? `trail ${order.trail_percent}%`
        : null;
  const shown = prices.map(written).join(" / ");
  if (trail === null) return prices.length === 0 ? "--" : shown;
  return prices.length === 0 ? trail : `${shown} (${trail})`;
}

/** An order in a sentence: its type and price (`STP 90.00`, `MKT`), an Underlying stop as `Stop · TSLA ≤ 396.00`. */
export function orderName(order: OrderRow): string {
  const price = orderPrice(order);
  if (order.underlying_stop) return `${orderType(order)} · ${price}`;
  return price === "--" ? order.type : `${order.type} ${price}`;
}

/** The closed drawer's one line: `Account DU815011 · Net Liq $2,576 · P&L +$0.00`. */
export function accountSummary(message: AccountMessage | null): string {
  if (message === null) return "Account · no data";
  if (!message.available) return "Account data unavailable";
  const parts = [
    `Account ${message.account}`,
    `Net Liq ${formatMoney(message.net_liquidation)}`,
    `P&L ${formatPnl(message.daily_pnl, null)}`,
  ];
  if (message.stale) parts.push("stale");
  return parts.join(" · ");
}

/** The trading limits in effect, as the account header shows them (a percent, `null` for off). */
export type TradingLimits = {
  dailyLoss: number | null;
  sharesBudget: number | null;
  // What a share order with no quantity loses at its stop (spec 51)
  sharesRisk: number | null;
  optionsBudget: number | null;
  // What an option order with no quantity loses at its stop (spec 69)
  optionsRisk: number | null;
  // What a future's Open with no quantity loses at its stop (spec 72)
  futuresRisk: number | null;
};

function percentOf(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** The limits of the settings in effect. */
export function limitsOf(effective: Values): TradingLimits {
  return {
    dailyLoss: percentOf(effective.daily_loss_percent),
    sharesBudget: percentOf(effective.order_budget_percent),
    sharesRisk: percentOf(effective.order_risk_percent),
    optionsBudget: percentOf(effective.opt_budget_percent),
    optionsRisk: percentOf(effective.opt_risk_percent),
    futuresRisk: percentOf(effective.fut_risk_percent),
  };
}

/** A percent as `2%` or `0.5%`. */
function formatPercent(percent: number): string {
  return `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(percent)}%`;
}

/**
 * A limit as the dollars it comes to of `base` (Net Liq for the daily loss, cash for
 * the budgets) and its percent: `{amount: "$52", percent: "(2%)"}`. `off` where none
 * is set; the percent alone where there's no base to take it of.
 */
export function limitParts(
  percent: number | null,
  base: number | null,
): { amount: string; percent: string | null } {
  if (percent === null) return { amount: "off", percent: null };
  if (base === null) return { amount: formatPercent(percent), percent: null };
  return {
    amount: formatMoney((base * percent) / 100),
    percent: `(${formatPercent(percent)})`,
  };
}

/** What the open drawer's header warns of, apart from the values. */
export function accountNotices(message: AccountMessage | null): string[] {
  if (message === null || !message.available) return [];
  const notices: string[] = [];
  if (message.stale) notices.push("stale: showing the last values heard");
  if (message.accounts > 1)
    notices.push(`IB manages ${message.accounts} accounts: showing the first`);
  return notices;
}

// The least the open drawer is tall: its header and a row of a table
export const MIN_DRAWER_HEIGHT = 132;

/** The tabs of the panel right of the positions. */
export type ActivityTab = "positions" | "orders" | "summary";

export const ACTIVITY_TABS: ActivityTab[] = ["positions", "orders", "summary"];

/**
 * How much of the daily loss limit (a percent of Net Liq) the day's P&L has
 * used: the dollars of each and the share of the two, 0 to 1. Null with no
 * limit, or with either figure unknown.
 */
export function lossLimitUse(
  pnl: number | null,
  percent: number | null,
  netLiquidation: number | null,
): { used: number; limit: number; share: number } | null {
  if (pnl === null || percent === null || netLiquidation === null) return null;
  const limit = (netLiquidation * percent) / 100;
  if (limit <= 0) return null;
  const used = Math.max(0, -pnl);
  return { used, limit, share: Math.min(1, used / limit) };
}

/** Tabs shown in one column of the drawer: the one in front and its share of the width. */
export type DrawerColumn = { tabs: ActivityTab[]; active: ActivityTab; width: number };

/**
 * The drawer's state: whether it's open, how tall it is when it is, its columns
 * of tabs left to right (every tab in exactly one) and the tab chosen last,
 * the one in front where the columns don't fit and show as one.
 */
export type DrawerState = { open: boolean; height: number; tab: ActivityTab; columns: DrawerColumn[] };

// The least a column is wide
export const MIN_COLUMN_WIDTH = 320;
// And what the edge between two takes (index.css)
export const COLUMN_GAP = 21;

// Where a dragged tab is let go: among a column's tabs (before the one at
// `at`) or in a column of its own at one side of it
export type TabTarget =
  | { kind: "join"; column: number; at: number }
  | { kind: "split"; column: number; side: "left" | "right" };

const oneColumn = (active: ActivityTab): DrawerColumn[] => [
  { tabs: [...ACTIVITY_TABS], active, width: 1 },
];

// The columns with their shares adding up to 1: under that, flex leaves a gap
function filled(columns: DrawerColumn[]): DrawerColumn[] {
  const total = columns.reduce((sum, column) => sum + column.width, 0);
  return columns.map((column) => ({ ...column, width: column.width / total }));
}

/** The drawer with `tab` chosen: in front in its column. */
export function selectTab(state: DrawerState, tab: ActivityTab): DrawerState {
  return {
    ...state,
    tab,
    columns: state.columns.map((column) =>
      column.tabs.includes(tab) ? { ...column, active: tab } : column,
    ),
  };
}

/** The drawer with `tab` moved to `target`, chosen there; `state` itself if that changes nothing. */
export function moveTab(state: DrawerState, tab: ActivityTab, target: TabTarget): DrawerState {
  const from = state.columns.findIndex((column) => column.tabs.includes(tab));
  const to = state.columns[target.column];
  if (from < 0 || !to) return state;
  // A column that is only this tab has nowhere to split it to beside itself
  if (target.kind === "split" && from === target.column && to.tabs.length === 1) return state;
  const columns = state.columns.map((column) => ({ ...column, tabs: [...column.tabs] }));
  const source = columns[from];
  const destination = columns[target.column];
  const index = source.tabs.indexOf(tab);
  source.tabs.splice(index, 1);
  if (source.active === tab) source.active = source.tabs[Math.min(index, source.tabs.length - 1)];
  if (target.kind === "join") {
    const at = source === destination && index < target.at ? target.at - 1 : target.at;
    if (source === destination && at === index) return state;
    destination.tabs.splice(at, 0, tab);
    destination.active = tab;
  } else {
    // The new column takes half of the one it was dropped on
    destination.width /= 2;
    const made: DrawerColumn = { tabs: [tab], active: tab, width: destination.width };
    columns.splice(target.column + (target.side === "right" ? 1 : 0), 0, made);
  }
  const next = columns.filter((column) => column.tabs.length > 0);
  // Back where it was: split off the side it already stood on alone
  const same =
    next.length === state.columns.length &&
    next.every((column, i) => column.tabs.join() === state.columns[i].tabs.join());
  return same ? state : { ...state, tab, columns: filled(next) };
}

/**
 * A tab moved one way from the keyboard: out to a column of its own on that
 * side if it shares one, else into the neighbour there.
 */
export function stepTab(state: DrawerState, tab: ActivityTab, step: 1 | -1): DrawerState {
  const from = state.columns.findIndex((column) => column.tabs.includes(tab));
  if (from < 0) return state;
  if (state.columns[from].tabs.length > 1) {
    return moveTab(state, tab, { kind: "split", column: from, side: step > 0 ? "right" : "left" });
  }
  const neighbour = state.columns[from + step];
  if (!neighbour) return state;
  return moveTab(state, tab, {
    kind: "join",
    column: from + step,
    at: step > 0 ? 0 : neighbour.tabs.length,
  });
}

/**
 * The edge right of column `left` moved by `delta` pixels, the two columns
 * beside it being `widths` pixels wide: neither under MIN_COLUMN_WIDTH, and the
 * others keep theirs.
 */
export function resizeColumns(
  columns: DrawerColumn[],
  left: number,
  widths: readonly [number, number],
  delta: number,
): DrawerColumn[] {
  const pixels = widths[0] + widths[1];
  if (!columns[left + 1] || pixels < 2 * MIN_COLUMN_WIDTH) return columns;
  const first = Math.max(MIN_COLUMN_WIDTH, Math.min(widths[0] + delta, pixels - MIN_COLUMN_WIDTH));
  const shares = columns[left].width + columns[left + 1].width;
  const share = (shares * first) / pixels;
  return columns.map((column, i) =>
    i === left ? { ...column, width: share } : i === left + 1 ? { ...column, width: shares - share } : column,
  );
}

/** The columns as `width` pixels can show them: as kept, or all in one where they don't fit. */
export function fitColumns(state: DrawerState, width: number): DrawerColumn[] {
  const count = state.columns.length;
  if (count === 1 || width >= count * MIN_COLUMN_WIDTH + (count - 1) * COLUMN_GAP) return state.columns;
  return [{ tabs: state.columns.flatMap((column) => column.tabs), active: state.tab, width: 1 }];
}

// The kept columns, if every tab is in exactly one of them; null otherwise
function columnsOf(value: unknown): DrawerColumn[] | null {
  if (!Array.isArray(value)) return null;
  const columns: DrawerColumn[] = [];
  for (const item of value as unknown[]) {
    const kept = item && typeof item === "object" ? (item as Record<string, unknown>) : null;
    if (!kept || !Array.isArray(kept.tabs)) return null;
    const tabs: ActivityTab[] = [];
    for (const name of kept.tabs as unknown[]) {
      const tab = ACTIVITY_TABS.find((tab) => tab === name);
      if (!tab) return null;
      tabs.push(tab);
    }
    if (tabs.length === 0) return null;
    const { width } = kept;
    columns.push({
      tabs,
      active: tabs.find((tab) => tab === kept.active) ?? tabs[0],
      width: typeof width === "number" && Number.isFinite(width) && width > 0 ? width : 1,
    });
  }
  const all = columns.flatMap((column) => column.tabs);
  return all.length === ACTIVITY_TABS.length && ACTIVITY_TABS.every((tab) => all.includes(tab))
    ? filled(columns)
    : null;
}

export const DEFAULT_DRAWER: DrawerState = {
  open: false,
  height: 280,
  tab: "positions",
  columns: oneColumn("positions"),
};

/**
 * A height as the drawer can be: whole pixels, at most half the window (the
 * charts keep the rest) and at least what shows its header and a row.
 */
export function clampDrawerHeight(
  height: number,
  windowHeight: number,
): number {
  const most = Math.floor(windowHeight / 2);
  return Math.max(MIN_DRAWER_HEIGHT, Math.min(Math.round(height), most));
}

// The kept state's key (ADR 0013)
const KEY = "account";

/** Value read as a drawer's state, a field it hasn't a valid value for as at first. */
export function drawerOf(value: unknown): DrawerState {
  const kept =
    value && typeof value === "object"
      ? (value as Record<string, unknown>)
      : null;
  const height = kept?.height;
  const tab = ACTIVITY_TABS.find((tab) => tab === kept?.tab) ?? DEFAULT_DRAWER.tab;
  return {
    open: kept?.open === true,
    height:
      typeof height === "number" && Number.isFinite(height) && height > 0
        ? height
        : DEFAULT_DRAWER.height,
    tab,
    // Kept before there were columns: all together, on the tab it was on
    columns: columnsOf(kept?.columns) ?? oneColumn(tab),
  };
}

/** The state kept: closed at its default height if it keeps nothing. */
export function loadDrawer(): DrawerState {
  return drawerOf(prefs.get(KEY));
}

/** Keeps the state. */
export function saveDrawer(state: DrawerState) {
  prefs.set(KEY, state);
}

// A calendar day (2026-12-18) as written of an expiration: `Dec 18`, or `Fri, Dec 18`
function expirationDay(day: string, weekday?: "short"): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", {
    weekday,
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

/** What marks the row of a holding the roll left behind (spec 72), null for any other. */
export function oldMonthMark(row: Pick<Instrument, "old_month_expires">): string | null {
  return row.old_month_expires ? `Old month · expires ${expirationDay(row.old_month_expires)}` : null;
}

/**
 * What to say of the holdings the roll left behind that weren't told of yet
 * (`told`: their ids), and those told of now with them. The app never closes
 * or rolls one: it only says.
 */
export function oldMonthNotices(
  account: AccountMessage | null,
  told: ReadonlySet<number>,
): { notices: string[]; told: ReadonlySet<number> } {
  const fresh = account?.available && !account.stale ? account.positions : [];
  const untold = fresh.filter((row) => row.old_month_expires && row.qty !== 0 && !told.has(row.id));
  if (!untold.length) return { notices: [], told };
  return {
    notices: untold.map(
      (row) =>
        `You still hold ${formatQty(Math.abs(row.qty))} ${instrumentName(row)}: it expires ${expirationDay(row.old_month_expires!, "short")}`,
    ),
    told: new Set([...told, ...untold.map((row) => row.id)]),
  };
}
