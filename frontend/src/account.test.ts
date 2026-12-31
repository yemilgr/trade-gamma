import { afterEach, describe, expect, test, vi } from "vitest";
import {
  accountNotices,
  accountSummary,
  clampDrawerHeight,
  DEFAULT_DRAWER,
  drawerOf,
  lossLimitUse,
  formatAmount,
  limitParts,
  formatMoney,
  limitsOf,
  formatPnl,
  formatPnlParts,
  sideTone,
  typeTone,
  formatQty,
  netTone,
  sortTrades,
  instrumentName,
  onTickerChart,
  oldMonthMark,
  oldMonthNotices,
  loadDrawer,
  MIN_DRAWER_HEIGHT,
  orderPrice,
  pnlTone,
  rowTicker,
  positionDirection,
  positionTarget,
  orderTarget,
  tradeTarget,
  saveDrawer,
  fitColumns,
  moveTab,
  resizeColumns,
  selectTab,
  stepTab,
  type DrawerState,
  sortOrders,
  groupOrders,
  legKind,
  orderName,
  orderType,
  orderTone,
  cancelQuestion,
  bracketSummary,
  sortPositions,
  closeOrder,
  closeQuestion,
  closesAt,
  breakEvenDisabled,
  breakEvenQuestion,
  breakEvenPlan,
  breakEvenTrailDisabled,
  heldPosition,
  resendLine,
} from "./account.ts";
import type {
  AccountMessage,
  Instrument,
  OrderRow,
  PositionRow,
  TradeSummaryRow,
} from "./types.ts";
import { stubStorage } from "./prefsTestStorage.ts";

afterEach(() => vi.unstubAllGlobals());


describe("formatMoney", () => {
  test("is whole dollars with thousands separators", () => {
    expect(formatMoney(2576.4)).toBe("$2,576");
    expect(formatMoney(17175.1)).toBe("$17,175");
    expect(formatMoney(129)).toBe("$129");
    expect(formatMoney(0)).toBe("$0");
  });

  test("rounds to the nearest dollar", () => {
    expect(formatMoney(2576.5)).toBe("$2,577");
    expect(formatMoney(2576.49)).toBe("$2,576");
  });

  test("has a true minus for a debit", () => {
    expect(formatMoney(-1234.56)).toBe("−$1,235");
  });

  test("is -- where IB sent none, never $0", () => {
    expect(formatMoney(null)).toBe("--");
  });
});

describe("formatPnlParts", () => {
  test("splits the amount from its parenthesised %", () => {
    expect(formatPnlParts(-12.5, -0.4851)).toEqual({
      amount: "−$12.50",
      percent: "(−0.49%)",
    });
    expect(formatPnlParts(5, null)).toEqual({
      amount: "+$5.00",
      percent: null,
    });
    expect(formatPnlParts(null, 1)).toEqual({ amount: "--", percent: null });
  });
});

describe("formatPnl", () => {
  test("is signed with two decimals and its % of the equity the day started with", () => {
    expect(formatPnl(25.76, 1.00994)).toBe("+$25.76 (1.01%)");
    expect(formatPnl(0, 0)).toBe("+$0.00 (0.00%)");
  });

  test("has a true minus on a loss, in the amount and in the %", () => {
    expect(formatPnl(-12.5, -0.4851)).toBe("−$12.50 (−0.49%)");
  });

  test("is a loss too small to show as zero, with no minus", () => {
    expect(formatPnl(-0.001, -0.0001)).toBe("+$0.00 (0.00%)");
  });

  test("has thousands separators", () => {
    expect(formatPnl(1234.5, 3.2)).toBe("+$1,234.50 (3.20%)");
  });

  test("is the amount alone while the % is unknown", () => {
    expect(formatPnl(25.76, null)).toBe("+$25.76");
  });

  test("is -- where IB sent no P&L", () => {
    expect(formatPnl(null, null)).toBe("--");
  });
});

describe("pnlTone", () => {
  test("is positive, negative, or neither for zero (as shown) and unknown", () => {
    expect(pnlTone(25.76)).toBe("positive");
    expect(pnlTone(-12.5)).toBe("negative");
    expect(pnlTone(0)).toBe("neutral");
    expect(pnlTone(0.004)).toBe("neutral");
    expect(pnlTone(-0.004)).toBe("neutral");
    expect(pnlTone(null)).toBe("neutral");
  });
});

// What IB sent of a paper account
const PAPER: Extract<AccountMessage, { available: true }> = {
  type: "account",
  available: true,
  stale: false,
  account: "DU815011",
  mode: "paper",
  accounts: 1,
  currency: "USD",
  net_liquidation: 2576.4,
  cash: 2576.4,
  buying_power: 17175.1,
  daily_pnl: 0,
  daily_pnl_pct: 0,
  positions: [],
  orders: [],
  trades: [],
};

describe("accountSummary", () => {
  test("is the account, its net liquidation and its P&L of the day", () => {
    expect(accountSummary(PAPER)).toBe(
      "Account DU815011 · Net Liq $2,576 · P&L +$0.00",
    );
  });

  test("has -- for what IB sent none of", () => {
    expect(
      accountSummary({ ...PAPER, net_liquidation: null, daily_pnl: null }),
    ).toBe("Account DU815011 · Net Liq -- · P&L --");
  });

  test("says it is stale while IB is down", () => {
    expect(accountSummary({ ...PAPER, stale: true, daily_pnl: -12.5 })).toBe(
      "Account DU815011 · Net Liq $2,576 · P&L −$12.50 · stale",
    );
  });

  test("says IB has no account to read", () => {
    const none: AccountMessage = {
      type: "account",
      available: false,
      stale: false,
      account: null,
    };
    expect(accountSummary(none)).toBe("Account data unavailable");
  });

  test("says there is no data before the backend has any", () => {
    expect(accountSummary(null)).toBe("Account · no data");
  });
});

describe("accountNotices", () => {
  test("are none for an account read as it is", () => {
    expect(accountNotices(PAPER)).toEqual([]);
    expect(accountNotices(null)).toEqual([]);
  });

  test("say the values are the last heard while IB is down", () => {
    expect(accountNotices({ ...PAPER, stale: true })).toEqual([
      "stale: showing the last values heard",
    ]);
  });

  test("say which of several accounts is shown", () => {
    expect(accountNotices({ ...PAPER, accounts: 2 })).toEqual([
      "IB manages 2 accounts: showing the first",
    ]);
  });
});

describe("clampDrawerHeight", () => {
  test("keeps a height that fits", () => {
    expect(clampDrawerHeight(240, 900)).toBe(240);
  });

  test("is at most half the window", () => {
    expect(clampDrawerHeight(700, 900)).toBe(450);
    expect(clampDrawerHeight(450, 900)).toBe(450);
  });

  test("is at least what shows the header and a row", () => {
    expect(clampDrawerHeight(20, 900)).toBe(MIN_DRAWER_HEIGHT);
  });

  test("is that least in a window too short for half of it", () => {
    expect(clampDrawerHeight(300, 160)).toBe(MIN_DRAWER_HEIGHT);
  });

  test("is a whole number of pixels", () => {
    expect(clampDrawerHeight(240.6, 900)).toBe(241);
  });
});

describe("lossLimitUse", () => {
  test("is what today's loss takes of the limit, a percent of Net Liq", () => {
    expect(lossLimitUse(-171, 10, 6840)).toEqual({ used: 171, limit: 684, share: 0.25 });
  });

  test("uses nothing on a day in profit, and no more than all of it", () => {
    expect(lossLimitUse(50, 10, 1000)).toEqual({ used: 0, limit: 100, share: 0 });
    expect(lossLimitUse(-500, 10, 1000)?.share).toBe(1);
  });

  test("is unknown with no limit or a figure missing", () => {
    expect(lossLimitUse(null, 10, 1000)).toBeNull();
    expect(lossLimitUse(-1, null, 1000)).toBeNull();
    expect(lossLimitUse(-1, 10, null)).toBeNull();
    expect(lossLimitUse(-1, 10, 0)).toBeNull();
  });
});

describe("the drawer kept in the browser", () => {
  test("is closed, at its default height, with nothing kept", () => {
    stubStorage({});
    expect(loadDrawer()).toEqual(DEFAULT_DRAWER);
    expect(DEFAULT_DRAWER.open).toBe(false);
  });

  test("comes back as it was left", () => {
    stubStorage({});
    saveDrawer({ ...DEFAULT_DRAWER, open: true, height: 310, tab: "summary" });
    expect(loadDrawer()).toMatchObject({ open: true, height: 310, tab: "summary" });
  });

  test("is read field by field: one that is not valid is as at first", () => {
    expect(drawerOf({ open: "yes", height: 310 })).toMatchObject({
      open: false,
      height: 310,
      tab: "positions",
    });
    expect(drawerOf({ open: true, height: "tall" })).toMatchObject({
      open: true,
      height: DEFAULT_DRAWER.height,
      tab: "positions",
    });
    expect(drawerOf({ open: true, height: -5 }).height).toBe(
      DEFAULT_DRAWER.height,
    );
    expect(drawerOf({ open: true, height: NaN }).height).toBe(
      DEFAULT_DRAWER.height,
    );
    expect(drawerOf({ open: true })).toMatchObject({
      open: true,
      height: DEFAULT_DRAWER.height,
      tab: "positions",
    });
    expect(drawerOf({ tab: "trades" }).tab).toBe("positions");
  });

  test("is as at first if what was kept is not a drawer, or not even JSON", () => {
    for (const kept of ["null", "3", '"open"', "[true]", "{oops"]) {
      stubStorage({ "trade-gamma.account": kept });
      expect(loadDrawer()).toEqual(DEFAULT_DRAWER);
    }
  });

  test("is as at first where the browser keeps nothing, and keeping it fails quietly", () => {
    stubStorage("throws");
    expect(loadDrawer()).toEqual(DEFAULT_DRAWER);
    expect(() =>
      saveDrawer({ ...DEFAULT_DRAWER, open: true, height: 310, tab: "orders" }),
    ).not.toThrow();
  });
});

describe("the drawer's columns of tabs", () => {
  const layout = (state: DrawerState) =>
    state.columns.map((column) => column.tabs.map((tab) => (tab === column.active ? `[${tab}]` : tab)).join(" "));
  const split = (state: DrawerState) => moveTab(state, "orders", { kind: "split", column: 0, side: "right" });

  test("gives a tab dropped on a side a column of its own, with half the width", () => {
    const state = split(DEFAULT_DRAWER);
    expect(layout(state)).toEqual(["[positions] summary", "[orders]"]);
    expect(state.tab).toBe("orders");
    expect(state.columns.map((column) => column.width)).toEqual([0.5, 0.5]);
    expect(layout(moveTab(DEFAULT_DRAWER, "positions", { kind: "split", column: 0, side: "right" }))).toEqual([
      "[orders] summary",
      "[positions]",
    ]);
  });

  test("joins a tab among another's, and drops the column left empty", () => {
    const state = moveTab(split(DEFAULT_DRAWER), "orders", { kind: "join", column: 0, at: 0 });
    expect(layout(state)).toEqual(["[orders] positions summary"]);
    expect(state.columns[0].width).toBe(1);
  });

  test("reorders within a column", () => {
    const state = moveTab(DEFAULT_DRAWER, "positions", { kind: "join", column: 0, at: 3 });
    expect(layout(state)).toEqual(["orders summary [positions]"]);
  });

  test("is left as it was by a drop that changes nothing", () => {
    const two = split(DEFAULT_DRAWER);
    expect(moveTab(two, "orders", { kind: "split", column: 1, side: "left" })).toBe(two);
    expect(moveTab(two, "orders", { kind: "split", column: 0, side: "right" })).toBe(two);
    expect(moveTab(DEFAULT_DRAWER, "orders", { kind: "join", column: 0, at: 1 })).toBe(DEFAULT_DRAWER);
    expect(moveTab(DEFAULT_DRAWER, "orders", { kind: "join", column: 0, at: 2 })).toBe(DEFAULT_DRAWER);
  });

  test("moves a tab from the keyboard out of its column, then into the neighbour", () => {
    const out = stepTab(DEFAULT_DRAWER, "orders", -1);
    expect(layout(out)).toEqual(["[orders]", "[positions] summary"]);
    expect(layout(stepTab(out, "orders", 1))).toEqual(["[orders] positions summary"]);
    expect(stepTab(out, "orders", -1)).toBe(out);
  });

  test("chooses a tab in its column", () => {
    const state = selectTab(split(DEFAULT_DRAWER), "summary");
    expect(layout(state)).toEqual(["positions [summary]", "[orders]"]);
    expect(state.tab).toBe("summary");
  });

  test("shows as one column where they don't fit, on the tab chosen last", () => {
    const state = split(DEFAULT_DRAWER);
    expect(fitColumns(state, 661)).toBe(state.columns);
    expect(fitColumns(state, 660)).toEqual([{ tabs: ["positions", "summary", "orders"], active: "orders", width: 1 }]);
  });

  test("moves an edge between two columns, neither under the least", () => {
    const { columns } = split(DEFAULT_DRAWER);
    const widths = (next: typeof columns) => next.map((column) => column.width);
    expect(widths(resizeColumns(columns, 0, [500, 500], 100))).toEqual([0.6, 0.4]);
    expect(widths(resizeColumns(columns, 0, [500, 500], -400))).toEqual([0.32, 0.6799999999999999]);
    expect(resizeColumns(columns, 0, [300, 300], 50)).toBe(columns);
  });

  test("comes back as kept, and as one where a kept tab is missing or twice", () => {
    const state = split(DEFAULT_DRAWER);
    expect(drawerOf(state).columns).toEqual(state.columns);
    for (const tabs of [["positions"], ["positions", "orders", "summary", "orders"], ["positions", "orders", "x"]]) {
      expect(layout(drawerOf({ tab: "orders", columns: [{ tabs }] }))).toEqual(["positions [orders] summary"]);
    }
  });
});

const STOCK: Instrument = {
  symbol: "SPY",
  sec_type: "STK",
  underlying: "SPY",
  expiry: null,
  strike: null,
  right: null,
};
const CALL: Instrument = {
  ...STOCK,
  sec_type: "OPT",
  expiry: "20261106",
  strike: 650,
  right: "C",
};
const FUTURE: Instrument = {
  ...STOCK,
  symbol: "ES",
  sec_type: "FUT",
  underlying: null,
};

describe("instrumentName", () => {
  test("is a stock or ETF by its symbol", () => {
    expect(instrumentName(STOCK)).toBe("SPY");
  });

  test("is an option as its symbol, expiry, strike and right", () => {
    expect(instrumentName(CALL)).toBe("SPY 06 Nov 26 650 C");
    expect(
      instrumentName({
        ...CALL,
        expiry: "20270115",
        strike: 652.5,
        right: "P",
      }),
    ).toBe("SPY 15 Jan 27 652.5 P");
  });

  test("is the symbol alone for an option IB gave no expiry, strike or right", () => {
    expect(instrumentName({ ...CALL, expiry: null })).toBe("SPY");
    expect(instrumentName({ ...CALL, strike: null })).toBe("SPY");
  });

  test("shows an expiry it cannot read as it is", () => {
    expect(instrumentName({ ...CALL, expiry: "202611" })).toBe(
      "SPY 202611 650 C",
    );
  });
});

describe("rowTicker", () => {
  test("is the underlying of a stock and of an option", () => {
    expect(rowTicker(STOCK)).toBe("SPY");
    expect(rowTicker(CALL)).toBe("SPY");
  });

  test("is none for what has no ticker, a future", () => {
    expect(rowTicker(FUTURE)).toBeNull();
  });
});

describe("positionTarget", () => {
  const held = (instrument: Instrument): PositionRow => ({
    ...position("SPY", 100),
    ...instrument,
    id: 712345,
    avg_price: 4.2,
  });

  test("is the contract of an option position: its id, name and underlying", () => {
    expect(positionTarget(held(CALL))).toEqual({
      kind: "contract",
      contract: {
        conId: 712345,
        name: "SPY 06 Nov 26 650 C",
        symbol: "SPY",
      },
    });
  });

  test("is the ticker of a stock position, as before", () => {
    expect(positionTarget(held(STOCK))).toEqual({ kind: "ticker", symbol: "SPY" });
  });

  test("is none for a future, which has no ticker", () => {
    expect(positionTarget(held(FUTURE))).toBeNull();
  });

  test("is none for an option with no underlying to go back to", () => {
    expect(positionTarget(held({ ...CALL, underlying: null }))).toBeNull();
  });
});

describe("tradeTarget", () => {
  const trade = (instrument: Instrument, over: Partial<TradeSummaryRow> = {}): TradeSummaryRow => ({
    ...instrument,
    id: 712345,
    buys: 1,
    sells: 0,
    net: 1,
    avg_buy: 3.1,
    avg_sell: null,
    realized: null,
    ...over,
  });
  test("is the option's contract", () => {
    expect(tradeTarget(trade(CALL))).toEqual({
      kind: "contract",
      contract: { conId: 712345, name: "SPY 06 Nov 26 650 C", symbol: "SPY" },
    });
  });

  test("is the ticker of a stock, none for a future or an option with no underlying", () => {
    expect(tradeTarget(trade(STOCK))).toEqual({ kind: "ticker", symbol: "SPY" });
    expect(tradeTarget(trade(FUTURE))).toBeNull();
    expect(tradeTarget(trade({ ...CALL, underlying: null }))).toBeNull();
  });
});

describe("orderTarget", () => {
  const on = (instrument: Instrument, over: Partial<OrderRow> = {}): OrderRow => ({
    ...order(5, "LMT", 4.5, null),
    ...instrument,
    con_id: 712345,
    ...over,
  });

  test("is the option's contract", () => {
    expect(orderTarget(on(CALL))).toEqual({
      kind: "contract",
      contract: { conId: 712345, name: "SPY 06 Nov 26 650 C", symbol: "SPY" },
    });
  });

  test("is the ticker of a stock, none for a future or an option with no underlying", () => {
    expect(orderTarget(on(STOCK))).toEqual({ kind: "ticker", symbol: "SPY" });
    expect(orderTarget(on(FUTURE))).toBeNull();
    expect(orderTarget(on({ ...CALL, underlying: null }))).toBeNull();
  });
});

describe("formatAmount and formatQty", () => {
  test("are dollars and cents, and none where IB sent none", () => {
    expect(formatAmount(6900)).toBe("$6,900.00");
    expect(formatAmount(-37.5)).toBe("−$37.50");
    expect(formatAmount(-0.001)).toBe("$0.00");
    expect(formatAmount(null)).toBe("--");
  });

  test("is a whole quantity, a short one with a true minus", () => {
    expect(formatQty(10)).toBe("10");
    expect(formatQty(1200)).toBe("1,200");
    expect(formatQty(-2)).toBe("−2");
  });
});

function position(symbol: string, value: number | null): PositionRow {
  return {
    ...STOCK,
    symbol,
    id: 1,
    qty: 1,
    avg_price: 0,
    cost: 0,
    market_value: value,
    unrealized: null,
    unrealized_pct: null,
    realized: null,
    realized_pct: null,
  };
}

describe("sortPositions", () => {
  test("puts the largest market value first, a short one and one with none after", () => {
    const sorted = sortPositions([
      position("B", -500),
      position("A", 7000),
      position("N", null),
      position("C", 700),
    ]);

    expect(sorted.map((row) => row.symbol)).toEqual(["A", "C", "B", "N"]);
  });

  test("leaves the list it is given as it was", () => {
    const rows = [position("A", 1), position("B", 2)];
    sortPositions(rows);
    expect(rows.map((row) => row.symbol)).toEqual(["A", "B"]);
  });
});

function order(
  id: number,
  type: string,
  limit: number | null,
  stop: number | null,
): OrderRow {
  return {
    ...STOCK,
    con_id: 756733,
    id,
    order_id: id,
    parent_id: null,
    side: "SELL",
    qty: 10,
    type,
    limit,
    stop,
    trail_amount: null,
    trail_percent: null,
    tif: "DAY",
    status: "Submitted",
    modifiable: true,
    resizable: true,
  };
}

describe("orderPrice", () => {
  test("is the stop and how far it trails for a trailing stop", () => {
    const trail = { ...order(1, "TRAIL", null, 1.74), trail_amount: 0.25 };
    expect(orderPrice(trail)).toBe("1.74 (trail 0.25)");
  });

  test("is only how far it trails until IB has worked out the stop", () => {
    const amount = { ...order(1, "TRAIL", null, null), trail_amount: 0.25 };
    const percent = { ...order(1, "TRAIL", null, null), trail_percent: 2 };
    expect(orderPrice(amount)).toBe("trail 0.25");
    expect(orderPrice(percent)).toBe("trail 2%");
  });

  test("is the limit of a limit order and the stop of a stop one", () => {
    expect(orderPrice(order(1, "LMT", 690, null))).toBe("690.00");
    expect(orderPrice(order(1, "STP", null, 680.5))).toBe("680.50");
  });

  test("is the stop then the limit of a stop-limit order", () => {
    expect(orderPrice(order(1, "STP LMT", 679.5, 680))).toBe("680.00 / 679.50");
  });

  test("is none for a market order", () => {
    expect(orderPrice(order(1, "MKT", null, null))).toBe("--");
  });
});

describe("an option's Underlying stop in the orders list (spec 69)", () => {
  const call = {
    ...order(1, "MKT", null, null),
    symbol: "TSLA",
    sec_type: "OPT",
    expiry: "20261106",
    strike: 400,
    right: "C",
    parent_id: 7,
    underlying_stop: { price: 396, above: false },
  };
  const put = { ...call, right: "P", underlying_stop: { price: 1400.5, above: true } };

  test("is a stop at a price of the underlying, not a market order", () => {
    expect(orderType(call)).toBe("Stop");
    expect(orderPrice(call)).toBe("TSLA ≤ 396.00");
    expect(orderName(call)).toBe("Stop · TSLA ≤ 396.00");
    expect(orderName(put)).toBe("Stop · TSLA ≥ 1,400.50");
    expect(orderTone(call)).toBe("stop");
  });

  test("says the target it carries too (spec 75)", () => {
    const both = { ...call, underlying_stop: { price: 396, above: false, target: 402 } };
    expect(orderPrice(both)).toBe("TSLA ≤ 396.00 · TP ≥ 402.00");
    const bear = { ...put, underlying_stop: { price: 400, above: true, target: 394 } };
    expect(orderName(bear)).toBe("Stop · TSLA ≥ 400.00 · TP ≤ 394.00");
  });

  test("any other order keeps its type", () => {
    const market = order(1, "MKT", null, null);
    expect(orderType(market)).toBe("MKT");
    expect(orderName(market)).toBe("MKT");
    expect(orderName(order(1, "STP", null, 90))).toBe("STP 90.00");
  });

  test("is its Bracket's stop loss", () => {
    expect(legKind(call)).toBe("stop");
    const target = { ...order(2, "LMT", 1.4, null), parent_id: 7 };
    expect(bracketSummary([target, call])).toBe("TP 1.40 · SL TSLA ≤ 396.00");
  });

  test("is named when it is cancelled", () => {
    expect(cancelQuestion([call])).toBe("Cancel the Stop · TSLA ≤ 396.00 on TSLA 06 Nov 26 400 C?");
  });
});

describe("sortOrders", () => {
  test("puts the newest first, by IB permanent id", () => {
    const sorted = sortOrders([
      order(10, "LMT", 1, null),
      order(30, "LMT", 1, null),
      order(20, "LMT", 1, null),
    ]);

    expect(sorted.map((row) => row.id)).toEqual([30, 20, 10]);
  });
});

describe("groupOrders", () => {
  const leg = (id: number, type: string, parent: number, price: number) => ({
    ...order(id, type, type === "LMT" ? price : null, type === "STP" ? price : null),
    parent_id: parent,
  });

  test("groups the legs of a Bracket under their resting parent", () => {
    const parent = order(100, "LMT", 650, null);
    const items = groupOrders([
      leg(102, "LMT", 100, 660),
      parent,
      leg(101, "STP", 100, 640),
      order(50, "LMT", 1, null),
    ]);

    expect(items.map((item) => item.kind)).toEqual(["bracket", "single"]);
    const bracket = items[0];
    expect(bracket.kind === "bracket" && bracket.rows.map((row) => row.id)).toEqual([
      100, 101, 102,
    ]);
  });

  test("groups two legs whose parent has filled, and leaves a lone leg plain", () => {
    const pair = groupOrders([leg(11, "STP", 10, 640), leg(12, "LMT", 10, 660)]);
    expect(pair).toHaveLength(1);
    expect(pair[0].kind).toBe("bracket");

    const lone = groupOrders([leg(11, "STP", 10, 640)]);
    expect(lone[0].kind).toBe("single");
  });

  test("lists the newest group or order first", () => {
    const items = groupOrders([
      order(5, "LMT", 1, null),
      leg(21, "STP", 20, 640),
      leg(22, "LMT", 20, 660),
    ]);
    expect(items.map((item) => item.kind)).toEqual(["bracket", "single"]);
  });
});

describe("groupOrders: a Bracket put on a holding", () => {
  // A stop and a take profit in one OCA group, with no parent (spec 45)
  const oca = (id: number, type: string, price: number, group: string, con = 1) => ({
    ...order(id, type, type === "LMT" ? price : null, type === "STP" ? price : null),
    con_id: con,
    oca_group: group,
  });

  test("lists the orders that share an OCA group as a Bracket, the stop first", () => {
    const items = groupOrders([oca(12, "LMT", 5.17, "BE-1-9"), oca(11, "STP", 0.42, "BE-1-9")]);

    expect(items).toHaveLength(1);
    const bracket = items[0];
    expect(bracket.kind === "bracket" && bracket.rows.map((row) => row.id)).toEqual([11, 12]);
    expect(bracket.kind === "bracket" && bracketSummary(bracket.rows)).toBe("TP 5.17 · SL 0.42");
  });

  test("leaves an order alone in its group, and groups of other contracts apart", () => {
    expect(groupOrders([oca(11, "STP", 0.42, "BE-1-9")])[0].kind).toBe("single");
    const items = groupOrders([oca(11, "STP", 1, "g", 1), oca(12, "LMT", 2, "g", 2)]);
    expect(items.map((item) => item.kind)).toEqual(["single", "single"]);
  });

  test("gives its orders the legs' icons", () => {
    expect(legKind(oca(1, "LMT", 5, "g"), true)).toBe("profit");
    expect(legKind(oca(1, "STP", 5, "g"), true)).toBe("stop");
    expect(legKind(oca(1, "STP LMT", 5, "g"), true)).toBe("stop");
    expect(legKind({ ...oca(1, "TRAIL", 5, "g") }, true)).toBe("stop");
    expect(legKind(oca(1, "LMT", 5, "g"))).toBeNull();
  });
});

describe("bracketSummary", () => {
  test("says the take profit and the stop loss", () => {
    const rows = [
      { ...order(2, "STP", null, 640), parent_id: 1 },
      { ...order(3, "LMT", 660, null), parent_id: 1 },
    ];
    expect(bracketSummary(rows)).toBe("TP 660.00 · SL 640.00");
  });
});

describe("sideTone", () => {
  test("tells a buy from a sell, whatever the case", () => {
    expect(sideTone("BUY")).toBe("buy");
    expect(sideTone("sell")).toBe("sell");
    expect(sideTone("SSHORT")).toBe("other");
  });
});

describe("typeTone", () => {
  test("groups the stop kinds and leaves an unknown type plain", () => {
    expect(typeTone("MKT")).toBe("market");
    expect(typeTone("LMT")).toBe("limit");
    expect(typeTone("STP")).toBe("stop");
    expect(typeTone("STP LMT")).toBe("stop");
    expect(typeTone("TRAIL")).toBe("stop");
    expect(typeTone("REL")).toBe("other");
  });
});

describe("sortTrades", () => {
  test("puts an instrument by its name, an option after its underlying", () => {
    const row = (symbol: string, strike: number | null): TradeSummaryRow => ({
      ...(strike === null ? STOCK : CALL),
      symbol,
      strike,
      id: 1,
      buys: 1,
      sells: 1,
      net: 0,
      avg_buy: null,
      avg_sell: null,
      realized: null,
    });
    const sorted = sortTrades([
      row("SMCI", null),
      row("QQQ", 675),
      row("INTC", null),
      row("QQQ", null),
    ]);
    expect(sorted.map((r) => r.symbol + (r.strike ?? ""))).toEqual([
      "INTC",
      "QQQ",
      "QQQ675",
      "SMCI",
    ]);
  });
});

describe("netTone", () => {
  test("is long over zero, short under it and flat at zero", () => {
    expect(netTone(2)).toBe("long");
    expect(netTone(-100)).toBe("short");
    expect(netTone(0)).toBe("flat");
  });
});

describe("closeOrder", () => {
  const held = (qty: number): PositionRow => ({ ...position("SPY", 1), qty });

  test("sells what a long holds and buys back what a short owes", () => {
    expect(closeOrder(held(10), 100)).toEqual({ action: "SELL", quantity: 10 });
    expect(closeOrder(held(-3), 100)).toEqual({ action: "BUY", quantity: 3 });
  });

  test("closes half rounded up, a single unit whole", () => {
    expect(closeOrder(held(7), 50)).toEqual({ action: "SELL", quantity: 4 });
    expect(closeOrder(held(-10), 50)).toEqual({ action: "BUY", quantity: 5 });
    expect(closeOrder(held(1), 50)).toEqual({ action: "SELL", quantity: 1 });
  });
});

describe("closeQuestion", () => {
  const held = (qty: number): PositionRow => ({ ...position("SPY", 1), qty });

  test("says what will be sent and of how much is held", () => {
    expect(closeQuestion(held(10), 100)).toBe("Close 10 SPY at market?");
    expect(closeQuestion(held(-3), 50)).toBe("Close Half: buy 2 of 3 SPY at market?");
    expect(closeQuestion(held(10), 30)).toBe("Close 30%: sell 3 of 10 SPY at market?");
    expect(closeQuestion(held(-3), 10)).toBe("Close 10%: buy 1 of 3 SPY at market?");
    expect(closeQuestion(held(7), 90)).toBe("Close 7 SPY at market?");
  });

  test("shares close at a limit outside regular hours, options always at market", () => {
    expect(closesAt(held(10), "pre")).toBe("limit");
    expect(closesAt(held(10), "post")).toBe("limit");
    expect(closesAt(held(10), "open")).toBe("market");
    expect(closesAt(held(10), "closed")).toBe("market");
    expect(closesAt({ ...held(1), sec_type: "OPT" }, "pre")).toBe("market");
    expect(closeQuestion(held(10), 100, "limit")).toBe("Close 10 SPY at a limit?");
    expect(closeQuestion(held(-3), 50, "limit")).toBe("Close Half: buy 2 of 3 SPY at a limit?");
  });

  test("a half of one unit is the whole close", () => {
    expect(closeQuestion(held(1), 50)).toBe("Close 1 SPY at market?");
  });

  test("names an option as the row does", () => {
    const call: PositionRow = {
      ...held(4),
      sec_type: "OPT",
      expiry: "20261106",
      strike: 650,
      right: "C",
    };
    expect(closeQuestion(call, 50)).toBe("Close Half: sell 2 of 4 SPY 06 Nov 26 650 C at market?");
  });
});

describe("break-even buttons and dialog", () => {
  const held = (qty: number, unrealized: number | null): PositionRow => ({
    ...position("SPY", 1),
    qty,
    unrealized,
  });
  const trail = (over: Partial<OrderRow> = {}): OrderRow => ({
    ...order(1, "TRAIL", null, null),
    ...over,
  });

  test("a holding in profit, or with no P&L known yet, enables both", () => {
    expect(breakEvenDisabled(held(10, 5), [])).toBeNull();
    expect(breakEvenDisabled(held(-10, 5), [])).toBeNull();
    expect(breakEvenDisabled(held(10, null), [])).toBeNull();
  });

  test("a holding not in profit is disabled with its reason", () => {
    expect(breakEvenDisabled(held(10, 0), [])).toBe("Not in profit yet");
    expect(breakEvenDisabled(held(10, -3), [])).toBe("Not in profit yet");
  });

  test("a TRAIL of this connection on the holding disables it, first", () => {
    expect(breakEvenDisabled(held(10, -3), [trail()])).toBe("Already trailing");
    expect(breakEvenDisabled(held(10, 5), [trail()])).toBe("Already trailing");
  });

  test("a TRAIL of another application, another contract or another type does not", () => {
    expect(breakEvenDisabled(held(10, 5), [trail({ modifiable: false })])).toBeNull();
    expect(breakEvenDisabled(held(10, 5), [trail({ symbol: "QQQ", underlying: "QQQ" })])).toBeNull();
    expect(breakEvenDisabled(held(10, 5), [trail({ type: "STP" })])).toBeNull();
    // An Underlying stop, which they replace
    const watching = trail({ type: "MKT", stop: null, underlying_stop: { price: 396, above: false } });
    expect(breakEvenDisabled(held(10, 5), [watching])).toBeNull();
  });

  test("a Managed Trail on the holding disables BE Trail only", () => {
    const on = held(10, 5);
    expect(breakEvenTrailDisabled(on, [], [{ con_id: on.id }])).toBe("Already trailing");
    expect(breakEvenTrailDisabled(on, [], [{ con_id: on.id + 1 }])).toBeNull();
    expect(breakEvenTrailDisabled(held(10, -3), [], [])).toBe("Not in profit yet");
    expect(breakEvenDisabled(on, [])).toBeNull();
  });

  test("the question names the action and the holding", () => {
    expect(breakEvenQuestion("stop", held(10, 5))).toBe("BE Stop: protect 10 SPY at its break-even?");
    expect(breakEvenQuestion("trail", held(-3, 5))).toBe("BE Trail: trail 3 SPY from its break-even?");
  });

  test("the plan says what will be done, from the backend's preview", () => {
    const stop = { eligible: true, reason: null, break_even: 12.34, quantity: 10, last: 13, action: "move" as const, uncovered: 0 };
    expect(breakEvenPlan("stop", stop)).toEqual({ lines: ["Break-even 12.34", "Move stop to 12.34"], refusal: null });
    expect(breakEvenPlan("stop", { ...stop, action: "create" })?.lines).toContain("Create stop at 12.34");
    expect(breakEvenPlan("stop", { ...stop, uncovered: 4 })?.lines).toContain("4 of 10 stay without a stop");
    expect(breakEvenPlan("stop", { ...stop, quantity: -10, uncovered: 4 })?.lines).toContain(
      "4 of 10 stay without a stop",
    );
    const trailing = { eligible: true, reason: null, break_even: 12.34, quantity: 10, last: 12.74, distance: 0.4, take_profit_kept: true };
    expect(breakEvenPlan("trail", trailing)?.lines).toEqual([
      "Break-even 12.34",
      "Trail from 12.34, 0.40 behind",
      "The take profit stays",
    ]);
    expect(breakEvenPlan("trail", { ...trailing, take_profit_kept: false })?.lines).not.toContain("The take profit stays");
  });

  test("a trail the app manages leaves what it doesn't cover without a stop", () => {
    const managed = { eligible: true, reason: null, break_even: 12.34, quantity: 10, last: 12.74, distance: 0.4, managed: true, uncovered: 4 };
    expect(breakEvenPlan("trail", managed).lines).toContain("4 of 10 stay without a stop");
    expect(breakEvenPlan("trail", { ...managed, managed: false }).lines).toContain(
      "4 of 10 stay without a trailing stop",
    );
  });

  test("the plan says a stop that doesn't work now is replaced, and what to know of it", () => {
    const stop = { eligible: true, reason: null, break_even: 12.34, quantity: 10, last: 13, action: "replace" as const, uncovered: 0 };
    expect(breakEvenPlan("stop", { ...stop, note: "Pre-market: a stop limit" }).lines).toEqual([
      "Break-even 12.34",
      "Replace its stop with one at 12.34",
      "Pre-market: a stop limit",
    ]);
  });

  test("the plan names the Underlying stop it replaces, at its price of the underlying", () => {
    const held = { eligible: true, reason: null, break_even: 12.34, quantity: 10, last: 12.74, replaces_underlying: [396] };
    expect(breakEvenPlan("stop", { ...held, action: "replace", uncovered: 0 }).lines).toEqual([
      "Break-even 12.34",
      "Replace its stop with one at 12.34",
      "Replaces the underlying stop at 396.00",
    ]);
    expect(breakEvenPlan("trail", { ...held, distance: 0.4, replaces_underlying: [396, 394] }).lines).toContain(
      "Replaces the underlying stops at 396.00 and 394.00",
    );
  });

  test("the plan says the target that goes with the Underlying stop (spec 75)", () => {
    const held = { eligible: true, reason: null, break_even: 12.34, quantity: 10, last: 12.74, replaces_underlying: [396], drops_targets: [402] };
    expect(breakEvenPlan("stop", { ...held, action: "replace" }).lines).toContain(
      "Replaces the underlying stop at 396.00 and its target at 402.00",
    );
  });

  test("the plan says which orders are resent in the OCA group", () => {
    const stop = { eligible: true, reason: null, break_even: 12.34, quantity: 10, last: 13, action: "create" as const, uncovered: 0 };
    expect(breakEvenPlan("stop", { ...stop, resends: ["take profit"] }).lines).toEqual([
      "Break-even 12.34",
      "Create stop at 12.34",
      "The take profit is resent",
    ]);
    expect(breakEvenPlan("stop", { ...stop, resends: [] }).lines).toHaveLength(2);
    expect(breakEvenPlan("stop", { ...stop, replaces_underlying: [] }).lines).toHaveLength(2);
    expect(breakEvenPlan("stop", stop).lines).toHaveLength(2);
    const trailing = { eligible: true, reason: null, break_even: 12.34, quantity: 10, last: 12.74, distance: 0.4, take_profit_kept: true };
    expect(breakEvenPlan("trail", { ...trailing, resends: ["take profit"] }).lines).toContain(
      "The take profit is resent",
    );
  });

  test("the line of what is resent names each kind once, and the count", () => {
    expect(resendLine([])).toBeNull();
    expect(resendLine(undefined)).toBeNull();
    expect(resendLine(["take profit"])).toBe("The take profit is resent");
    expect(resendLine(["take profit", "take profit"])).toBe("The take profits are resent");
    expect(resendLine(["stop", "trailing stop"])).toBe("The stop and the trailing stop are resent");
  });

  test("a preview that is not eligible is a refusal with the backend's reason", () => {
    const refused = { eligible: false, reason: "Not in profit yet", break_even: 12.34, quantity: 10, last: 12, action: "create" as const, uncovered: 0 };
    expect(breakEvenPlan("stop", refused)).toEqual({ lines: [], refusal: "Not in profit yet" });
  });
});

describe("trading limits", () => {
  test("limitsOf reads the percents, null for any not a number", () => {
    expect(
      limitsOf({ daily_loss_percent: 2, order_budget_percent: null, order_risk_percent: 1, opt_budget_percent: 0.5, opt_risk_percent: 3 }),
    ).toEqual({ dailyLoss: 2, sharesBudget: null, sharesRisk: 1, optionsBudget: 0.5, optionsRisk: 3, futuresRisk: null });
    expect(limitsOf({ opt_budget_percent: "x" as never })).toEqual({
      dailyLoss: null,
      sharesBudget: null,
      sharesRisk: null,
      futuresRisk: null,
      optionsBudget: null,
      optionsRisk: null,
    });
  });

  test("limitParts works the percent out of the base", () => {
    expect(limitParts(2, 2576)).toEqual({ amount: "$52", percent: "(2%)" });
    expect(limitParts(0.5, 10000)).toEqual({ amount: "$50", percent: "(0.5%)" });
    expect(limitParts(null, 2576)).toEqual({ amount: "off", percent: null });
    expect(limitParts(2, null)).toEqual({ amount: "2%", percent: null });
  });
});

describe("legKind", () => {
  const leg = (type: string, parent: number | null) => ({
    ...order(1, type, type === "LMT" ? 660 : null, type === "STP" ? 640 : null),
    parent_id: parent,
  });

  test("a Bracket's LMT leg is the profit taker and its STP leg the stop loss", () => {
    expect(legKind(leg("LMT", 100))).toBe("profit");
    expect(legKind(leg("STP", 100))).toBe("stop");
  });
  test("a parent or a plain order has none", () => {
    expect(legKind(leg("LMT", null))).toBeNull();
    expect(legKind(leg("STP", null))).toBeNull();
  });
});

describe("heldPosition: the holding of the active chart", () => {
  const shares = { ...position("SPY", 1000), id: 756733, qty: 100 };
  const option = { ...position("SPY", 800), id: 712345, qty: 2, sec_type: "OPT" };
  const message = (positions: PositionRow[], over: object = {}) =>
    ({ type: "account", available: true, stale: false, positions, ...over }) as unknown as AccountMessage;

  test("a ticker chart's is the shares of its symbol, long or short", () => {
    expect(heldPosition(message([option, shares]), null, "SPY")).toBe(shares);
    const short = { ...shares, qty: -100 };
    expect(heldPosition(message([short]), null, "SPY")).toBe(short);
  });

  test("a contract chart's is the position of that contract", () => {
    expect(heldPosition(message([shares, option]), { conId: 712345 }, "SPY")).toBe(option);
  });

  test("is null for another symbol, a flat or closed position, a stale or missing account", () => {
    expect(heldPosition(message([shares]), null, "QQQ")).toBeNull();
    expect(heldPosition(message([option]), null, "SPY")).toBeNull();
    expect(heldPosition(message([{ ...shares, qty: 0 }]), null, "SPY")).toBeNull();
    expect(heldPosition(message([shares]), { conId: 1 }, "SPY")).toBeNull();
    expect(heldPosition(message([shares], { stale: true }), null, "SPY")).toBeNull();
    expect(heldPosition(null, null, "SPY")).toBeNull();
    expect(heldPosition({ type: "account", available: false, stale: false, account: null }, null, "SPY")).toBeNull();
  });
});

describe("positionDirection", () => {
  const held = (qty: number, right: "C" | "P" | null = null): PositionRow => ({
    ...position("SPY", 0),
    ...(right ? { ...CALL, right } : STOCK),
    qty,
  });

  test("shares go the way they're held", () => {
    expect(positionDirection(held(100))).toBe("bullish");
    expect(positionDirection(held(-100))).toBe("bearish");
  });

  test("an option goes by its right, turned around when sold", () => {
    expect(positionDirection(held(1, "C"))).toBe("bullish");
    expect(positionDirection(held(1, "P"))).toBe("bearish");
    expect(positionDirection(held(-1, "C"))).toBe("bearish");
    expect(positionDirection(held(-1, "P"))).toBe("bullish");
  });

  test("nothing held has none", () => {
    expect(positionDirection(held(0))).toBeNull();
    expect(positionDirection(held(0, "P"))).toBeNull();
  });
});

describe("a holding left behind by the roll (spec 72)", () => {
  const held = (id: number, over: Partial<PositionRow> = {}) =>
    ({
      id,
      symbol: "MNQ",
      sec_type: "FUT",
      underlying: "MNQ1!",
      expiry: null,
      strike: null,
      right: null,
      contract_month: "202612",
      followed: false,
      old_month_expires: "2026-12-18",
      qty: 2,
      ...over,
    }) as PositionRow;
  const account = (...positions: PositionRow[]) =>
    ({ available: true, stale: false, positions }) as AccountMessage;

  test("its row is marked with the day it expires", () => {
    expect(oldMonthMark(held(1))).toBe("Old month · expires Dec 18");
    expect(oldMonthMark(held(1, { old_month_expires: null }))).toBeNull();
    expect(oldMonthMark(held(1, { old_month_expires: undefined }))).toBeNull();
  });

  test("is told of once, with how much is held", () => {
    const first = oldMonthNotices(account(held(1)), new Set());
    expect(first.notices).toEqual(["You still hold 2 MNQ Dec26: it expires Fri, Dec 18"]);
    expect(oldMonthNotices(account(held(1)), first.told).notices).toEqual([]);
  });

  test("counts a short one, and tells each holding apart", () => {
    const both = account(held(1, { qty: -3 }), held(2, { symbol: "ES", qty: 1 }));
    expect(oldMonthNotices(both, new Set()).notices).toEqual([
      "You still hold 3 MNQ Dec26: it expires Fri, Dec 18",
      "You still hold 1 ES Dec26: it expires Fri, Dec 18",
    ]);
  });

  test("says nothing of the front month, a closed holding, or an account not fresh", () => {
    const quiet = [
      account(held(1, { old_month_expires: null, followed: true })),
      account(held(1, { qty: 0 })),
      { ...account(held(1)), stale: true } as unknown as AccountMessage,
      { ...account(held(1)), available: false } as unknown as AccountMessage,
      null,
    ];
    for (const message of quiet) expect(oldMonthNotices(message, new Set()).notices).toEqual([]);
  });

  test("a row loads its continuous future, which draws nothing of it", () => {
    expect(positionTarget(held(1))).toEqual({ kind: "ticker", symbol: "MNQ1!" });
    expect(onTickerChart(held(1), "MNQ1!")).toBe(false);
  });
});
