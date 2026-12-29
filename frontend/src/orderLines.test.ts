import { describe, expect, test } from "vitest";
import type { ContractTarget } from "./contractChart.ts";
import {
  cancelNeedsAsk,
  cancelRowsOf,
  cancellable,
  dragStarted,
  dropOutcome,
  lineLabel,
  linkedLines,
  moveQuestion,
  orderLines,
  priceDrag,
  rejectionNotice,
  settle,
  linesDrawn,
  shownLinesOf,
  snapToTick,
  withMove,
  withoutMove,
  stacked,
  stockLines,
  heldEntry,
  tickerLines,
  tickerLinesBySymbol,
  underlyingStopLines,
  quantityLabel,
  rangeAt,
  orderIdOf,
} from "./orderLines.ts";
import type { AccountMessage, OrderRow, PositionRow, TrailRow } from "./types.ts";

const TARGET: ContractTarget = {
  conId: 712345,
  name: "SPY 06 Nov 26 650 C",
  symbol: "SPY",
};

const INSTRUMENT = {
  symbol: "SPY",
  sec_type: "OPT",
  underlying: "SPY",
  expiry: "20261106",
  strike: 650,
  right: "C",
};

function position(over: Partial<PositionRow> = {}): PositionRow {
  return {
    ...INSTRUMENT,
    id: 712345,
    qty: 2,
    avg_price: 3.5,
    cost: 700,
    market_value: 800,
    unrealized: 100,
    unrealized_pct: 14,
    realized: null,
    realized_pct: null,
    ...over,
  };
}

let next = 1;
function order(over: Partial<OrderRow> = {}): OrderRow {
  const id = next++;
  return {
    ...INSTRUMENT,
    id,
    order_id: id,
    parent_id: null,
    side: "SELL",
    qty: 2,
    type: "LMT",
    limit: 4.2,
    stop: null,
    tif: "GTC",
    status: "Submitted",
    modifiable: true,
    resizable: true,
    ...over,
  } as OrderRow;
}

function account(
  orders: OrderRow[],
  positions: PositionRow[] = [position()],
  stale = false,
): AccountMessage {
  return {
    type: "account",
    available: true,
    stale,
    account: "DU1",
    mode: "paper",
    accounts: 1,
    currency: "USD",
    net_liquidation: null,
    cash: null,
    buying_power: null,
    daily_pnl: null,
    daily_pnl_pct: null,
    positions,
    orders,
    trades: [],
  };
}

describe("orderLines: which orders are drawn", () => {
  test("a priced order on the shown contract is a line; a market order, another contract's and a dead account's are not", () => {
    const limit = order({ type: "LMT", limit: 4.2 });
    const market = order({ type: "MKT", limit: null });
    const other = order({ strike: 655, limit: 3 });
    const shares = order({ sec_type: "STK", expiry: null, strike: null, right: null, limit: 650 });
    const lines = orderLines(TARGET, account([limit, market, other, shares]));
    expect(lines.map((line) => line.id)).toEqual([limit.id]);
    expect(orderLines(TARGET, null)).toEqual([]);
    expect(orderLines(TARGET, { type: "account", available: false, stale: false, account: null })).toEqual([]);
  });

  test("nothing is drawn when the position is not in the account", () => {
    expect(orderLines(TARGET, account([order()], []))).toEqual([]);
  });

  test("a line is gone once its order leaves the stream", () => {
    const kept = order({ limit: 5 });
    const gone = order({ limit: 6 });
    expect(orderLines(TARGET, account([kept, gone]))).toHaveLength(2);
    expect(orderLines(TARGET, account([kept])).map((line) => line.id)).toEqual([kept.id]);
  });

  test("a stop sits at its trigger", () => {
    const stop = order({ type: "STP", limit: null, stop: 2.1 });
    expect(orderLines(TARGET, account([stop]))[0].price).toBe(2.1);
  });
});

describe("orderLines: labels", () => {
  test("a Bracket's legs are TP and SL with the price and the quantity", () => {
    const parent = order({ side: "BUY", limit: 3.5 });
    const tp = order({ parent_id: parent.order_id, type: "LMT", limit: 4.2 });
    const sl = order({ parent_id: parent.order_id, type: "STP", limit: null, stop: 2.1 });
    const lines = orderLines(TARGET, account([parent, tp, sl]));
    const labelOf = (id: number) => {
      const line = lines.find((l) => l.id === id)!;
      return lineLabel(line, line.price);
    };
    expect(labelOf(tp.id)).toBe("TP 4.20 · 2");
    expect(labelOf(sl.id)).toBe("SL 2.10 · 2");
    expect(labelOf(parent.id)).toBe("LMT 3.50 · 2");
  });

  test("a plain limit or stop is LMT / STP", () => {
    const limit = order({ limit: 4.2 });
    const stop = order({ type: "STP", limit: null, stop: 2.1 });
    const labels = orderLines(TARGET, account([limit, stop])).map((line) => lineLabel(line, line.price));
    // Newest first
    expect(labels).toEqual(["STP 2.10 · 2", "LMT 4.20 · 2"]);
  });

  test("a partly filled order shows what remains", () => {
    const partly = order({ qty: 10, remaining: 4 });
    const [line] = orderLines(TARGET, account([partly]));
    expect(lineLabel(line, line.price)).toBe("LMT 4.20 · 4");
  });
});

describe("orderLines: locked or movable", () => {
  test("a resizable order is, even locked, but not while IB is out", () => {
    const trail = order({ type: "TRAIL", stop: 2, limit: null, modifiable: false });
    expect(orderLines(TARGET, account([trail]))[0].resizable).toBe(true);
    const stale = { ...account([order()]), stale: true } as AccountMessage;
    expect(orderLines(TARGET, stale)[0].resizable).toBe(false);
  });

  test("a modifiable order is movable, with no reason", () => {
    const line = orderLines(TARGET, account([order()]))[0];
    expect(line.modifiable).toBe(true);
    expect(line.lockReason).toBeNull();
  });

  test("an order the connection can't modify is locked and says why, in English", () => {
    const tws = order({ order_id: 0, modifiable: false });
    const foreign = order({ modifiable: false });
    const trail = order({ type: "TRAIL", limit: null, stop: 2.1, modifiable: false });
    const lines = orderLines(TARGET, account([tws, foreign, trail]));
    const [a, b, c] = [tws, foreign, trail].map((row) => lines.find((line) => line.id === row.id)!);
    expect(a.modifiable).toBe(false);
    expect(a.lockReason).toBe("Placed in TWS: change its price there");
    expect(b.lockReason).toBe("Placed by another application: only the master API client can change it");
    expect(c.lockReason).toBe("Only a limit or a stop order can be changed here");
    // A priced order that is locked still draws
    expect(c.price).toBe(2.1);
  });

  test("a stop limit is a stop: drawn at its trigger, movable and kept on its side", () => {
    const parent = order({ side: "BUY", limit: 3 });
    const sl = order({ side: "SELL", parent_id: parent.order_id, type: "STP LMT", limit: 1.9, stop: 2 });
    const lines = orderLines(TARGET, account([parent, sl]));
    const line = lines.find((l) => l.id === sl.id)!;
    expect(lineLabel(line, line.price)).toBe("SL 2.00 · 2");
    expect(line.modifiable).toBe(true);
    expect(line.range).toEqual({ min: 0.01, max: 2.99 });
    expect(lines.find((l) => l.id === parent.id)!.range.min).toBe(2.01);
  });

  test("with the account stale, every line is locked", () => {
    const [line] = orderLines(TARGET, account([order()], [position()], true));
    expect(line.modifiable).toBe(false);
    expect(line.lockReason).toBe("IB is not connected");
  });
});

describe("orderLines: where a price may go", () => {
  const range = (row: OrderRow, rows: OrderRow[] = [row], held = position()) =>
    orderLines(TARGET, account(rows, [held])).find((line) => line.id === row.id)!.range;

  test("a take profit on a long's close stays above the holding's average price", () => {
    expect(range(order({ side: "SELL", type: "LMT", limit: 4.2 }))).toEqual({ min: 3.51, max: null });
  });

  test("a stop loss on a long's close stays below it", () => {
    expect(range(order({ side: "SELL", type: "STP", limit: null, stop: 2.1 }))).toEqual({
      min: 0.01,
      max: 3.49,
    });
  });

  test("on a short, the sides turn over", () => {
    const short = position({ qty: -2 });
    expect(range(order({ side: "BUY", type: "LMT", limit: 2 }), undefined, short)).toEqual({
      min: 0.01,
      max: 3.49,
    });
    expect(range(order({ side: "BUY", type: "STP", limit: null, stop: 5 }), undefined, short)).toEqual({
      min: 3.51,
      max: null,
    });
  });

  test("a Bracket's leg is judged against its resting parent's price, not the holding's", () => {
    const parent = order({ side: "BUY", limit: 3 });
    const tp = order({ side: "SELL", parent_id: parent.order_id, limit: 4 });
    const sl = order({ side: "SELL", parent_id: parent.order_id, type: "STP", limit: null, stop: 2 });
    expect(range(tp, [parent, tp, sl])).toEqual({ min: 3.01, max: null });
    expect(range(sl, [parent, tp, sl])).toEqual({ min: 0.01, max: 2.99 });
  });

  test("the entry of a Bracket stays short of its take profit and beyond its stop loss", () => {
    const parent = order({ side: "BUY", limit: 3 });
    const tp = order({ side: "SELL", parent_id: parent.order_id, limit: 4 });
    const sl = order({ side: "SELL", parent_id: parent.order_id, type: "STP", limit: null, stop: 2 });
    expect(range(parent, [parent, tp, sl])).toEqual({ min: 2.01, max: 3.99 });
  });

  test("a short's entry has its legs the other way round", () => {
    const parent = order({ side: "SELL", limit: 3 });
    const tp = order({ side: "BUY", parent_id: parent.order_id, limit: 2 });
    const sl = order({ side: "BUY", parent_id: parent.order_id, type: "STP", limit: null, stop: 4 });
    expect(range(parent, [parent, tp, sl])).toEqual({ min: 2.01, max: 3.99 });
  });

  test("an order that protects nothing is free above zero", () => {
    // A buy limit on a long: opens more
    expect(range(order({ side: "BUY", limit: 3 }))).toEqual({ min: 0.01, max: null });
  });

  test("an index option moves by nickels from $3", () => {
    const index = { symbol: "SPX" };
    const held = position({ ...index, avg_price: 3.5 });
    const target = { ...TARGET, symbol: "SPX" };
    const row = order({ ...index, side: "SELL", limit: 4 });
    const [line] = orderLines(target, account([row], [held]));
    expect(line.tick).toBe(0.05);
    expect(line.range).toEqual({ min: 3.55, max: null });
  });
});

describe("snapToTick", () => {
  // The same table as the backend's tests/test_order_price.py (SNAPS): the
  // frontend mirrors options.on_tick / option_tick, and the two must agree
  test.each([
    [4.204, false, 4.2],
    [4.206, false, 4.21],
    [3.02, true, 3.0],
    [3.03, true, 3.05],
    [2.994, true, 2.99],
  ])("%s (index: %s) snaps to %s", (raw, index, snapped) => {
    expect(snapToTick(raw, index)).toBe(snapped);
  });
});

describe("stacked", () => {
  test("lines at equal prices stack, the first (newest) on top and grabbed", () => {
    const rows = [order({ limit: 4.2 }), order({ limit: 4.2 }), order({ limit: 5 })];
    const lines = orderLines(TARGET, account(rows));
    const placed = stacked(lines);
    const depth = (id: number) => placed.find((p) => p.line.id === id)!.depth;
    expect(depth(rows[1].id)).toBe(0);
    expect(depth(rows[0].id)).toBe(1);
    expect(depth(rows[2].id)).toBe(0);
  });
});

describe("priceDrag", () => {
  const [tp] = orderLines(TARGET, account([order({ side: "SELL", limit: 4.2 })]));

  test("snaps to the tick", () => {
    expect(priceDrag(tp, 4.5649)).toEqual({ price: 4.56, outside: null });
  });

  test("stays at the edge of its side, and says it is outside", () => {
    const drag = priceDrag(tp, 3.0);
    expect(drag.price).toBe(3.51);
    expect(drag.outside).toBe("A take profit on SPY 06 Nov 26 650 C must be above 3.50");
  });
});

describe("dropOutcome", () => {
  const [tp] = orderLines(TARGET, account([order({ side: "SELL", limit: 4.2 })]));

  test("a new price on its side is sent", () => {
    expect(dropOutcome(tp, 4.5)).toEqual({ kind: "send", price: 4.5, from: 4.2 });
  });

  test("the same price after snapping does nothing", () => {
    expect(dropOutcome(tp, 4.2004)).toEqual({ kind: "none" });
  });

  test("a drop outside its side is rejected with the reason and nothing is sent", () => {
    expect(dropOutcome(tp, 3)).toEqual({
      kind: "rejected",
      reason: "A take profit on SPY 06 Nov 26 650 C must be above 3.50",
    });
  });

  test("a locked line never sends", () => {
    const [locked] = orderLines(TARGET, account([order({ modifiable: false })]));
    expect(dropOutcome(locked, 5)).toEqual({ kind: "none" });
  });
});

describe("dragStarted", () => {
  test("only past a small movement", () => {
    expect(dragStarted({ x: 10, y: 10 }, { x: 10, y: 12 })).toBe(false);
    expect(dragStarted({ x: 10, y: 10 }, { x: 10, y: 15 })).toBe(true);
    expect(dragStarted({ x: 10, y: 10 }, { x: 15, y: 10 })).toBe(true);
  });
});

describe("texts", () => {
  const [tp] = orderLines(TARGET, account([order({ side: "SELL", limit: 4.2 })]));

  test("the LIVE confirmation names the old and the new price", () => {
    expect(moveQuestion(tp, 4.5)).toBe("Move the limit order on SPY 06 Nov 26 650 C from 4.20 to 4.50?");
  });

  test("a bracket leg is named by its role", () => {
    const parent = order({ side: "BUY", limit: 3 });
    const leg = order({ parent_id: parent.order_id, limit: 4 });
    const line = orderLines(TARGET, account([parent, leg])).find((l) => l.id === leg.id)!;
    expect(moveQuestion(line, 4.5)).toBe("Move the take profit on SPY 06 Nov 26 650 C from 4.00 to 4.50?");
  });

  test("a rejection names the backend's reason and that the line is back", () => {
    expect(rejectionNotice(tp, "IB did not confirm the new price")).toBe(
      "Couldn't move the limit order on SPY 06 Nov 26 650 C: IB did not confirm the new price",
    );
  });
});

const SHARES = { symbol: "SPY", sec_type: "STK", underlying: "SPY", expiry: null, strike: null, right: null };

describe("stockLines: a ticker chart's lines", () => {
  const held = position({ ...SHARES, id: 756733, qty: 100, avg_price: 150 });
  const stock = (over: Partial<OrderRow> = {}) => order({ ...SHARES, qty: 100, ...over });

  test("only the stock orders on the symbol are drawn, not the options on it nor other symbols", () => {
    const limit = stock({ limit: 152 });
    const call = order({ limit: 4.2 });
    const other = stock({ symbol: "QQQ", limit: 400 });
    const market = stock({ type: "MKT", limit: null });
    const lines = stockLines("SPY", account([limit, call, other, market], [held, position()]));
    expect(lines.map((line) => line.id)).toEqual([limit.id]);
    expect(stockLines("SPY", null)).toEqual([]);
  });

  test("a stock with no position still has its lines, free above a cent", () => {
    const entry = stock({ side: "BUY", limit: 149 });
    const [line] = stockLines("SPY", account([entry], []));
    expect(line.range).toEqual({ min: 0.01, max: null });
    expect(line.modifiable).toBe(true);
  });

  test("the tick is a cent and the label has the share quantity, the remainder if partly filled", () => {
    const [line] = stockLines("SPY", account([stock({ limit: 152.2, remaining: 40 })], [held]));
    expect(line.tick).toBe(0.01);
    expect(line.index).toBe(false);
    expect(lineLabel(line, 152.2)).toBe("LMT 152.20 · 40");
    expect(priceDrag(line, 152.504).price).toBe(152.5);
  });

  test("selling a long: the limit stays above the average price, the stop below", () => {
    const [tp] = stockLines("SPY", account([stock({ limit: 152 })], [held]));
    const [sl] = stockLines("SPY", account([stock({ type: "STP", limit: null, stop: 148 })], [held]));
    expect(tp.range).toEqual({ min: 150.01, max: null });
    expect(sl.range).toEqual({ min: 0.01, max: 149.99 });
    expect(dropOutcome(tp, 149.5).kind).toBe("rejected");
  });

  test("a Bracket's legs are held against their entry", () => {
    const entry = stock({ side: "BUY", limit: 150 });
    const leg = stock({ parent_id: entry.order_id, limit: 155 });
    const lines = stockLines("SPY", account([entry, leg], []));
    const tp = lines.find((l) => l.id === leg.id)!;
    expect(tp.role).toBe("tp");
    expect(tp.range.min).toBe(150.01);
    expect(lines.find((l) => l.id === entry.id)!.range.max).toBe(154.99);
  });

  test("closing a short: the BUY limit stays below the average price, the BUY stop above", () => {
    const short = position({ ...SHARES, id: 756733, qty: -100, avg_price: 150 });
    const [tp] = stockLines("SPY", account([stock({ side: "BUY", limit: 148 })], [short]));
    const [sl] = stockLines("SPY", account([stock({ side: "BUY", type: "STP", limit: null, stop: 152 })], [short]));
    expect(tp.range).toEqual({ min: 0.01, max: 149.99 });
    expect(sl.range).toEqual({ min: 150.01, max: null });
  });

  test("a Bracket's child whose parent has filled has the holding as its reference", () => {
    const [tp] = stockLines("SPY", account([stock({ limit: 155, parent_id: 999 })], [held]));
    const [sl] = stockLines("SPY", account([stock({ type: "STP", limit: null, stop: 145, parent_id: 999 })], [held]));
    expect(tp.range).toEqual({ min: 150.01, max: null });
    expect(sl.range).toEqual({ min: 0.01, max: 149.99 });
  });

  test("with no holding a non-bracket SELL limit is free above a cent", () => {
    const [line] = stockLines("SPY", account([stock({ side: "SELL", limit: 160 })], []));
    expect(line.range).toEqual({ min: 0.01, max: null });
  });

  test("another application's order is locked, and so is everything with the account stale", () => {
    const foreign = stock({ limit: 152, modifiable: false });
    expect(stockLines("SPY", account([foreign], [held]))[0].lockReason).toMatch(/another application/);
    expect(stockLines("SPY", account([stock({ limit: 152 })], [held], true))[0].lockReason).toBe(
      "IB is not connected",
    );
  });

  test("the LIVE question names the symbol, not a contract", () => {
    const [tp] = stockLines("SPY", account([stock({ limit: 150.2, parent_id: 999 })], [held]));
    expect(moveQuestion(tp, 150.5)).toBe("Move the take profit on SPY from 150.20 to 150.50?");
    expect(rejectionNotice(tp, "no")).toBe("Couldn't move the take profit on SPY: no");
  });
});

describe("settle", () => {
  const [line] = orderLines(TARGET, account([order({ limit: 4.2 })]));

  test("a move waits while its line is still at the old price", () => {
    const pending = [{ id: line.id, price: 4.5 }];
    expect(settle(pending, [line])).toBe(pending);
  });

  test("it is over once the line shows the new price, or is gone, or nothing is waiting", () => {
    expect(settle([{ id: line.id, price: 4.2 }], [line])).toEqual([]);
    expect(settle([{ id: line.id + 99, price: 4.5 }], [line])).toEqual([]);
    expect(settle([], [line])).toEqual([]);
  });

  test("each line's move is its own: settling one keeps the other", () => {
    const other = { id: line.id + 99, price: 4.5 };
    const mine = { id: line.id, price: 4.5 };
    expect(settle([other, mine], [line])).toEqual([mine]);
  });

  test("a second move does not replace the first line's, only the same line's", () => {
    const first = { id: 1, price: 4.5 };
    const second = { id: 2, price: 2.5 };
    expect(withMove([first], second)).toEqual([first, second]);
    expect(withMove([first, second], { id: 1, price: 4.6 })).toEqual([second, { id: 1, price: 4.6 }]);
    expect(withoutMove([first, second], 1)).toEqual([second]);
  });
});

describe("tickerLinesBySymbol: one entry per chart's symbol", () => {
  test("repeated and empty symbols give a single entry or none", () => {
    const limit = order({ ...SHARES, qty: 100, limit: 152 });
    const by = tickerLinesBySymbol(["SPY", "QQQ", "SPY", ""], account([limit], []));
    expect([...by.keys()]).toEqual(["SPY", "QQQ"]);
    expect(by.get("SPY")?.map((line) => line.id)).toEqual([limit.id]);
    expect(by.get("QQQ")).toEqual([]);
  });
});

describe("linesDrawn: whether a chart draws its order lines", () => {
  test("on a contract, or on a ticker's latest session, never on a past one nor while loading", () => {
    expect(linesDrawn(true, null)).toBe(true);
    expect(linesDrawn(false, { session: null })).toBe(true);
    expect(linesDrawn(false, { session: "2026-11-06" })).toBe(false);
    expect(linesDrawn(false, null)).toBe(false);
  });
});

describe("shownLinesOf: the lines on screen", () => {
  const [a] = stockLines("SPY", account([order({ ...SHARES, qty: 100, limit: 152 })], []));
  const [b] = stockLines("SPY", account([order({ ...SHARES, qty: 100, limit: 153 })], []));

  test("charts that do not draw theirs contribute none", () => {
    expect(shownLinesOf([{ lines: [a], drawn: false }, { lines: [b], drawn: true }])).toEqual([b]);
  });

  test("an order on several charts counts once, by line id", () => {
    expect(shownLinesOf([{ lines: [a], drawn: true }, { lines: [a, b], drawn: true }])).toEqual([a, b]);
  });
});

describe("orderLines: cancelling from the pill's cross", () => {
  test("a plain order cancels alone, whichever application placed it", () => {
    const plain = order({ type: "STP", limit: null, stop: 3 });
    const foreign = order({ order_id: 0, limit: 5, modifiable: false });
    const acc = account([plain, foreign]);
    const [line] = orderLines(TARGET, acc).filter((l) => l.id === foreign.id);
    expect(cancelRowsOf(line, acc).map((r) => r.id)).toEqual([foreign.id]);
  });

  test("a Bracket's leg cancels the whole Bracket, its own row first", () => {
    const parent = order({ type: "LMT", limit: 4, side: "BUY" });
    const tp = order({ parent_id: parent.order_id, limit: 6 });
    const sl = order({ parent_id: parent.order_id, type: "STP", limit: null, stop: 3 });
    const acc = account([parent, tp, sl]);
    const line = orderLines(TARGET, acc).find((l) => l.id === sl.id)!;
    const rows = cancelRowsOf(line, acc);
    expect(rows[0].id).toBe(sl.id);
    expect(rows.map((r) => r.id).sort()).toEqual([parent.id, tp.id, sl.id].sort());
  });

  test("nothing to cancel once the order is gone", () => {
    const gone = order();
    const [line] = orderLines(TARGET, account([gone]));
    expect(cancelRowsOf(line, account([]))).toEqual([]);
    expect(cancelRowsOf(line, null)).toEqual([]);
  });

  test("the cross works unless IB is out; a Bracket always asks, a single order only in LIVE", () => {
    expect(cancellable(account([]))).toBe(true);
    expect(cancellable(account([], [], true))).toBe(false);
    expect(cancellable(null)).toBe(false);
    const a = order();
    expect(cancelNeedsAsk([a], false)).toBe(false);
    expect(cancelNeedsAsk([a], true)).toBe(true);
    expect(cancelNeedsAsk([a, order()], false)).toBe(true);
  });
});

describe("heldEntry: the average entry of what a chart shows, while held", () => {
  const shares = position({ ...SHARES, id: 756733, qty: 100, avg_price: 150 });

  test("is the stock holding's average price and side", () => {
    expect(heldEntry(null, "SPY", account([], [shares]))).toEqual({ price: 150, long: true });
    expect(heldEntry(null, "SPY", account([], [{ ...shares, qty: -100 }]))).toEqual({ price: 150, long: false });
  });

  test("is the contract's on a contract chart, not the shares'", () => {
    const call = position();
    expect(heldEntry(TARGET, "SPY", account([], [shares, call]))).toEqual({
      price: call.avg_price,
      long: call.qty > 0,
    });
    expect(heldEntry(TARGET, "SPY", account([], [shares]))).toBeNull();
  });

  test("is null with no position, a flat one, the option, another symbol or no account", () => {
    expect(heldEntry(null, "SPY", account([], []))).toBeNull();
    expect(heldEntry(null, "SPY", account([], [{ ...shares, qty: 0 }]))).toBeNull();
    expect(heldEntry(null, "SPY", account([], [position()]))).toBeNull();
    expect(heldEntry(null, "QQQ", account([], [shares]))).toBeNull();
    expect(heldEntry(null, "SPY", null)).toBeNull();
    expect(heldEntry(TARGET, "SPY", account([], [{ ...position(), qty: 0 }]))).toBeNull();
  });
});

describe("linked lines: a stop loss and a take profit that cancel each other", () => {
  const account = (orders: OrderRow[]) =>
    ({ available: true, stale: false, positions: [position()], orders }) as AccountMessage;
  const stop = (over: Partial<OrderRow> = {}) => order({ type: "STP", limit: null, stop: 2.1, ...over });
  const ids = (orders: OrderRow[]) =>
    linkedLines(orderLines(TARGET, account(orders))).map((group) => group.map((line) => line.id).sort((a, b) => a - b));

  test("the legs of one OCA group, with no parent", () => {
    const tp = order({ oca_group: "g" });
    const sl = stop({ oca_group: "g" });
    expect(ids([tp, sl, order()])).toEqual([[tp.id, sl.id]]);
  });

  test("the legs of a Bracket, not its entry", () => {
    const entry = order({ side: "BUY", limit: 3 });
    const tp = order({ parent_id: entry.order_id });
    const sl = stop({ parent_id: entry.order_id });
    expect(ids([entry, tp, sl])).toEqual([[tp.id, sl.id]]);
  });

  test("two Brackets apart, and a lone leg or loose orders not at all", () => {
    const [a, b] = [order({ oca_group: "a" }), stop({ oca_group: "a" })];
    const [c, d] = [order({ oca_group: "b" }), stop({ oca_group: "b" })];
    expect(ids([a, b, c, d]).sort((x, y) => x[0] - y[0])).toEqual([[a.id, b.id], [c.id, d.id]]);
    expect(ids([order({ oca_group: "c" }), order(), stop()])).toEqual([]);
  });
});

describe("underlyingStopLines: an option's Underlying stop on its underlying's chart", () => {
  const TSLA = { symbol: "TSLA", underlying: "TSLA", strike: 400, con_id: 400400 };
  // As IB rests it: a market order, with no price of its own
  const stop = (over: Partial<OrderRow> = {}) =>
    order({
      ...TSLA, type: "MKT", limit: null, stop: null, status: "PreSubmitted", qty: 5, parent_id: 900,
      underlying_stop: { price: 396, above: false }, ...over,
    });
  const held = position({ ...TSLA, id: 400400, qty: 5, avg_price: 1 });
  const lineOf = (row: OrderRow, over: Partial<AccountMessage> = {}) =>
    underlyingStopLines("TSLA", { ...account([row], [held]), ...over } as AccountMessage)[0];
  const put = () => stop({ strike: 396, right: "P", underlying_stop: { price: 400, above: true } });

  test("a call's is its Bracket's SL, with the contract beside the quantity", () => {
    const line = lineOf(stop());
    expect(lineLabel(line, line.price)).toBe("SL 396.00 · 5 × 400 C");
    expect(quantityLabel(line)).toBe("5 × 400 C");
    expect(line).toMatchObject({ role: "sl", name: "TSLA 06 Nov 26 400 C", modifiable: true, resizable: true });
  });

  test("a put's, partly filled, with half a dollar in its strike", () => {
    const line = lineOf({ ...put(), strike: 397.5, remaining: 2 });
    expect(lineLabel(line, line.price)).toBe("SL 400.00 · 2 × 397.5 P");
  });

  test("with only a target (spec 76), one take profit line whose cross cancels the order", () => {
    const row = stop({ underlying_stop: { price: null, above: false, target: 402 } });
    const lines = underlyingStopLines("TSLA", account([row], [held]));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ role: "tp", price: 402, target: true, resizable: true, id: -row.id });
    expect(lines[0].removesTarget).toBeUndefined();
    expect(cancelRowsOf(lines[0], account([row], [held]))).toEqual([row]);
  });

  test("the other lines' labels have no contract", () => {
    const [line] = orderLines(TARGET, account([order()]));
    expect(quantityLabel(line)).toBe("2");
  });

  test("one per order, with several contracts of the same underlying and of no other", () => {
    const rows = [stop(), put(), stop({ strike: 405 }), stop({ symbol: "SPY", underlying: "SPY" })];
    expect(underlyingStopLines("TSLA", account(rows, [held])).map((line) => line.id)).toEqual([
      rows[2].id, rows[1].id, rows[0].id,
    ]);
    expect(underlyingStopLines("TSLA", null)).toEqual([]);
  });

  test("it is drawn while its entry rests, with nothing held", () => {
    const entry = order({ ...TSLA, side: "BUY", type: "LMT", limit: 1, qty: 5 });
    const leg = stop({ parent_id: entry.order_id });
    expect(tickerLines("TSLA", account([entry, leg], [])).map((line) => line.id)).toEqual([leg.id]);
  });

  test("it sits beside the lines of the ticker's shares, newest first", () => {
    const shares = { symbol: "TSLA", sec_type: "STK", underlying: "TSLA", expiry: null, strike: null, right: null };
    const older = order({ ...shares, limit: 410 });
    const ours = stop();
    const newer = order({ ...shares, limit: 420 });
    const lines = tickerLines("TSLA", account([older, ours, newer], [held]));
    expect(lines.map((line) => line.id)).toEqual([newer.id, ours.id, older.id]);
    expect(stockLines("TSLA", account([older, ours, newer], [held]))).toHaveLength(2);
  });

  test("none on the contract's chart, whose scale is the premium", () => {
    const target = { conId: 400400, name: "TSLA 06 Nov 26 400 C", symbol: "TSLA" };
    expect(orderLines(target, account([stop()], [held]))).toEqual([]);
  });

  test("a conditional order placed in TWS has no line", () => {
    expect(underlyingStopLines("TSLA", account([stop({ underlying_stop: null })], [held]))).toEqual([]);
  });

  test("locked with the account stale, or when another application placed it", () => {
    expect(lineOf(stop(), { stale: true })).toMatchObject({
      modifiable: false, resizable: false, lockReason: "IB is not connected",
    });
    expect(lineOf(stop({ modifiable: false })).lockReason).toMatch(/another application/);
    expect(dropOutcome(lineOf(stop({ modifiable: false })), 397, 398)).toEqual({ kind: "none" });
  });

  test("a call's stays a cent under the underlying's price now, wherever that goes", () => {
    const line = lineOf(stop());
    expect(rangeAt(line, 398)).toEqual({ min: 0.01, max: 397.99 });
    expect(rangeAt(line, 398.004)).toEqual({ min: 0.01, max: 398 });
    // Past where it was at the entry, and past the option's average price
    expect(rangeAt(line, 405)).toEqual({ min: 0.01, max: 404.99 });
    expect(dropOutcome(line, 403.004, 405)).toEqual({ kind: "send", price: 403, from: 396 });
  });

  test("a put's stays a cent over it", () => {
    expect(rangeAt(lineOf(put()), 398)).toEqual({ min: 398.01, max: null });
  });

  test("the same drag is outside once the underlying crosses it", () => {
    const line = lineOf(stop());
    expect(priceDrag(line, 397.5, 398)).toEqual({ price: 397.5, outside: null });
    expect(priceDrag(line, 397.5, 397)).toEqual({
      price: 396.99,
      outside: "TSLA: underlying stop $397.50 must be below $397.00 for a call",
    });
    expect(dropOutcome(lineOf(put()), 398, 398)).toEqual({
      kind: "rejected",
      reason: "TSLA: underlying stop $398.00 must be above $398.00 for a put",
    });
  });

  test("with no price of the underlying here, the backend is the one that decides", () => {
    expect(dropOutcome(lineOf(stop()), 420, null)).toEqual({ kind: "send", price: 420, from: 396 });
  });

  test("an index's goes to the cent, not on its options' nickel", () => {
    const line = underlyingStopLines("SPX", account([
      stop({ symbol: "SPX", underlying: "SPX", strike: 5000, underlying_stop: { price: 4990, above: false } }),
    ]))[0];
    expect(priceDrag(line, 4991.234, 5000).price).toBe(4991.23);
  });

  test("the LIVE question and the notices name the contract and both prices", () => {
    const line = lineOf(stop());
    expect(moveQuestion(line, 397)).toBe("Move the underlying stop on TSLA 06 Nov 26 400 C from 396.00 to 397.00?");
    expect(rejectionNotice(line, "IB did not confirm", 397)).toBe(
      "Couldn't move the underlying stop on TSLA 06 Nov 26 400 C from 396.00 to 397.00: IB did not confirm",
    );
    // Dropped on the wrong side: the reason says where
    const { reason } = dropOutcome(line, 400, 398) as { reason: string };
    expect(rejectionNotice(line, reason)).toBe(
      "Couldn't move the underlying stop on TSLA 06 Nov 26 400 C from 396.00: " +
        "TSLA: underlying stop $400.00 must be below $398.00 for a call",
    );
  });

  test("a move waits until the account shows its new price", () => {
    const row = stop();
    const pending = [{ id: row.id, price: 397 }];
    expect(settle(pending, [lineOf(row)])).toBe(pending);
    expect(settle(pending, [lineOf({ ...row, underlying_stop: { price: 397, above: false } })])).toEqual([]);
  });
});

describe("a Managed Trail on the lines (spec 74)", () => {
  const stop = () => order({ type: "STP", limit: null, stop: 2.4, con_id: TARGET.conId, qty: 2 });
  const trail = (over: Partial<TrailRow> = {}): TrailRow => ({
    con_id: TARGET.conId,
    symbol: "SPY",
    source: "premium",
    below: true,
    mode: "$",
    value: 1.2,
    interval: "5m",
    move: "live",
    start_price: null,
    state: "trailing",
    pause_reason: null,
    lost: false,
    stop: 2.4,
    distance: 1.2,
    quantity: 2,
    path: [[0, 2.4]],
    user_stop: 2.4,
    ...over,
  });

  describe("on the option's underlying", () => {
    const watching = (over: Partial<OrderRow> = {}) =>
      order({
        ...stop(), type: "MKT", stop: null, limit: null, underlying_stop: { price: 396, above: false }, ...over,
      });
    const onUnderlying = (over: Partial<TrailRow> = {}) => trail({ source: "underlying", distance: 4, stop: 396, ...over });
    const lines = (trails: TrailRow[], rows = [watching()]) =>
      tickerLines(stop().underlying!, account(rows), trails);

    test("its Underlying stop's line says it trails, and names the contract", () => {
      const [line] = lines([onUnderlying()]);
      expect(lineLabel(line, line.price)).toBe(`TRAIL 396.00 · 4.00 behind · ${quantityLabel(line)}`);
      expect(quantityLabel(line)).toContain("×");
      expect(line).toMatchObject({ role: "sl", managed: true, paused: false, trail: { conId: stop().con_id, below: true } });
    });

    test("paused it says so, and the premium's stop is never its line", () => {
      const [paused] = lines([onUnderlying({ state: "paused" })]);
      expect(lineLabel(paused, paused.price)).toContain("TRAIL paused 396.00 · ");
      expect(paused.paused).toBe(true);
      expect(orderLines(TARGET, account([stop()]), [onUnderlying()])[0].managed).toBeUndefined();
    });

    test("waiting, one start line, however many stops", () => {
      const rows = [watching(), watching({ id: 77, order_id: 77, qty: 1 })];
      const found = lines([onUnderlying({ state: "waiting", start_price: 405 })], rows);
      const [start, ...others] = found.filter((line) => line.start);
      expect(others).toEqual([]);
      expect(lineLabel(start, start.price)).toBe("TRAIL starts 405.00");
      expect(priceDrag(start, 390, 400)).toMatchObject({
        outside: `The trail's start on ${start.name} must be above the market (400.00)`,
      });
    });
  });

  test("its stop says it trails and how far behind, in the stop color", () => {
    const [line] = orderLines(TARGET, account([stop()]), [trail()]);
    expect(lineLabel(line, line.price)).toBe("TRAIL 2.40 · 1.20 behind · 2");
    expect(line).toMatchObject({ role: "sl", paused: false, modifiable: true });
  });

  test("by candles it says how many are behind it; by ATR with none known yet, nothing", () => {
    const [candles] = orderLines(TARGET, account([stop()]), [trail({ mode: "candles", value: 3, distance: null })]);
    expect(lineLabel(candles, candles.price)).toBe("TRAIL 2.40 · 3 candles behind · 2");
    const [atr] = orderLines(TARGET, account([stop()]), [trail({ mode: "atr", value: 2, distance: null })]);
    expect(lineLabel(atr, atr.price)).toBe("TRAIL 2.40 · 2");
  });

  test("paused, or with no price to follow, it says so", () => {
    for (const over of [{ state: "paused" as const }, { lost: true }]) {
      const [line] = orderLines(TARGET, account([stop()]), [trail(over)]);
      expect(lineLabel(line, line.price)).toBe("TRAIL paused 2.40 · 2");
      expect(line.paused).toBe(true);
    }
  });

  describe("waiting for its start price", () => {
    const waiting = () => trail({ state: "waiting", start_price: 3.1 });
    const startLine = () => orderLines(TARGET, account([stop()]), [waiting()]).find((line) => line.start)!;

    test("a second line says where it starts, and drags", () => {
      const line = startLine();
      expect(lineLabel(line, line.price)).toBe("TRAIL starts 3.10");
      expect(line).toMatchObject({ price: 3.1, role: "sl", modifiable: true, resizable: false, group: null });
      expect(line.id).toBeLessThan(0);
    });

    test("it stays on the profit side of the market", () => {
      expect(priceDrag(startLine(), 2.5, 2.8)).toEqual({
        price: 2.81,
        outside: `The trail's start on ${TARGET.name} must be above the market (2.80)`,
      });
      expect(priceDrag(startLine(), 3.5, 2.8)).toEqual({ price: 3.5, outside: null });
    });

    test("none once started, and none with no stop drawn for it", () => {
      expect(orderLines(TARGET, account([stop()]), [trail()]).some((line) => line.start)).toBe(false);
      expect(orderLines(TARGET, account([]), [waiting()])).toEqual([]);
    });

    test("LIVE asks, and a refusal says what didn't move", () => {
      expect(moveQuestion(startLine(), 3.2)).toBe(`Move the trail's start on ${TARGET.name} from 3.10 to 3.20?`);
      expect(rejectionNotice(startLine(), "no")).toBe(`Couldn't move the trail's start on ${TARGET.name}: no`);
    });
  });

  test("its line is held short of the market while dragged, where the chart has a price", () => {
    const [line] = orderLines(TARGET, account([stop()]), [trail()]);
    expect(priceDrag(line, 3, 2.8).price).toBe(2.79);
    expect(priceDrag(line, 1, 2.8)).toEqual({ price: 1, outside: null });
  });

  test("it may be dragged past what the holding cost: the backend judges it by the market", () => {
    const [line] = orderLines(TARGET, account([stop()]), [trail()]);
    expect(dropOutcome(line, 5)).toEqual({ kind: "send", price: 5, from: 2.4 });
    expect(moveQuestion(line, 5)).toBe("Move the trailing stop on SPY 06 Nov 26 650 C from 2.40 to 5.00?");
  });

  test("only the holding's own stop on the closing side is the trail's", () => {
    const other = order({ type: "STP", limit: null, stop: 2.4, con_id: 1 });
    const buy = order({ type: "STP", limit: null, stop: 5, con_id: TARGET.conId, side: "BUY" });
    const limit = order({ type: "LMT", limit: 9, con_id: TARGET.conId });
    const lines = orderLines(TARGET, account([other, buy, limit]), [trail()]);
    expect(lines.map((line) => line.prefix).sort()).toEqual(["LMT", "STP", "STP"]);
  });

  test("a ticker's chart has its shares'", () => {
    const shares = position({ id: 5, sec_type: "STK", expiry: "", strike: 0, right: "" });
    const order_ = order({ type: "STP", limit: null, stop: 640, con_id: 5, sec_type: "STK", expiry: "", strike: 0, right: "" });
    const rows = [trail({ con_id: 5, source: "share" })];
    const [line] = tickerLines("SPY", account([order_], [shares]), rows);
    expect(line.prefix).toBe("TRAIL");
    expect(tickerLinesBySymbol(["SPY"], account([order_], [shares]), rows).get("SPY")?.[0].prefix).toBe("TRAIL");
  });

  test("an IB TRAIL shows its distance in the stop color, still locked", () => {
    const amount = order({ type: "TRAIL", limit: null, stop: 2.1, trail_amount: 0.4, modifiable: false });
    const percent = order({ type: "TRAIL", limit: null, stop: 2, trail_amount: null, trail_percent: 2.5, modifiable: false });
    const lines = orderLines(TARGET, account([amount, percent]));
    expect(lines.map((line) => lineLabel(line, line.price))).toEqual([
      "TRAIL 2.00 · 2.5% behind · 2",
      "TRAIL 2.10 · 0.40 behind · 2",
    ]);
    expect(lines.every((line) => line.role === "sl" && !line.modifiable)).toBe(true);
  });
});

describe("the lines of a waiting entry (spec 75)", () => {
  const TSLA = { symbol: "TSLA", underlying: "TSLA", strike: 400, con_id: 400400 };
  // As IB rests it: the conditional buy, and its stop with the target in one order
  const entry = (over: Partial<OrderRow> = {}) =>
    order({
      ...TSLA, order_id: 900, id: 900, side: "BUY", type: "MKT", limit: null, stop: null, drawing_id: "abc",
      waits_for: { price: 396, above: false }, remaining: 2, ...over,
    });
  const protection = (over: Partial<OrderRow> = {}) =>
    order({
      ...TSLA, order_id: 901, id: 901, type: "MKT", limit: null, stop: null, parent_id: 900,
      underlying_stop: { price: 395.5, above: false, target: 402 }, ...over,
    });
  const linesOf = (...rows: OrderRow[]) => underlyingStopLines("TSLA", account(rows, []));
  const byPrefix = (lines: ReturnType<typeof linesOf>) =>
    Object.fromEntries(lines.map((line) => [line.prefix, line]));

  test("an option's entry, stop and target, each naming the contract", () => {
    const lines = linesOf(entry(), protection());

    expect(lines.map((line) => lineLabel(line, line.price)).sort()).toEqual([
      "ENTRY 396.00 · 2 × 400 C",
      "SL 395.50 · 2 × 400 C",
      "TP 402.00 · 2 × 400 C",
    ]);
  });

  test("stop and target are two lines of one order: cancelled and linked together", () => {
    const { SL, TP } = byPrefix(linesOf(entry(), protection()));

    expect([orderIdOf(SL), orderIdOf(TP)]).toEqual([901, 901]);
    expect(SL.id).not.toBe(TP.id);
    expect(SL.group).toBe(TP.group);
  });

  test("the entry can't be dragged across the price, its stop or its target", () => {
    const { ENTRY } = byPrefix(linesOf(entry(), protection()));

    expect(rangeAt(ENTRY, 398)).toEqual({ min: 395.51, max: 397.99 });
    expect(dropOutcome(ENTRY, 399, 398)).toEqual({
      kind: "rejected",
      reason: "The entry on TSLA 06 Nov 26 400 C must stay below the market (398.00)",
    });
    expect(dropOutcome(ENTRY, 395, 398)).toEqual({
      kind: "rejected",
      reason: "The entry on TSLA 06 Nov 26 400 C must be above 395.50",
    });
    expect(dropOutcome(ENTRY, 397, 398)).toEqual({ kind: "send", price: 397, from: 396 });
  });

  test("while it waits, the stop stays short of the entry and the target past it", () => {
    const { SL, TP } = byPrefix(linesOf(entry(), protection()));

    expect(rangeAt(SL, 398).max).toBe(395.99);
    expect(rangeAt(TP, 398).min).toBe(398.01);
  });

  test("a put's are the other way round", () => {
    const rows = [
      entry({ right: "P", waits_for: { price: 400, above: true } }),
      protection({ right: "P", underlying_stop: { price: 400.5, above: true, target: 394 } }),
    ];
    const { ENTRY, SL, TP } = byPrefix(linesOf(...rows));

    expect(rangeAt(ENTRY, 398)).toEqual({ min: 398.01, max: 400.49 });
    expect(rangeAt(SL, 398).min).toBe(400.01);
    expect(rangeAt(TP, 398).max).toBe(397.99);
  });

  test("once the option is held, the target's line takes out only the target", () => {
    const { SL, TP } = byPrefix(linesOf(protection()));
    const rows = account([protection()], []);

    expect(TP.removesTarget).toBe(true);
    expect(SL.removesTarget).toBeUndefined();
    expect(cancelRowsOf(TP, rows).map((row) => row.id)).toEqual([901]);
  });

  test("while it waits, the target's line cancels the whole Open", () => {
    const { TP } = byPrefix(linesOf(entry(), protection()));

    expect(TP.removesTarget).toBeUndefined();
    expect(cancelRowsOf(TP, account([entry(), protection()], [])).map((row) => row.id).sort()).toEqual([900, 901]);
  });

  test("an entry partly filled has a held option: its target goes alone", () => {
    const { TP } = byPrefix(linesOf(entry({ remaining: 1 }), protection()));

    expect(TP.removesTarget).toBe(true);
  });

  test("an entry of shares is labelled, and stays on its side of the price", () => {
    const stock = { symbol: "SPY", sec_type: "STK", underlying: "SPY", expiry: null, strike: null, right: null };
    const waiting = order({ ...stock, side: "BUY", type: "LMT", limit: 98, drawing_id: "abc" });
    const [line] = stockLines("SPY", account([waiting], []));

    expect(lineLabel(line, line.price)).toBe("ENTRY 98.00 · 2");
    expect(dropOutcome(line, 101, 100)).toEqual({
      kind: "rejected",
      reason: "The entry on SPY must stay below the market (100.00)",
    });
    const breakout = stockLines("SPY", account([{ ...waiting, type: "STP", limit: null, stop: 101 }], []))[0];
    expect(rangeAt(breakout, 100).min).toBe(100.01);
  });
});

test("a partly filled option's entry is locked (spec 75)", () => {
  const rows = [
    order({
      symbol: "TSLA", underlying: "TSLA", strike: 400, order_id: 900, id: 900, side: "BUY", type: "MKT",
      limit: null, stop: null, drawing_id: "abc", waits_for: { price: 396, above: false }, qty: 2, remaining: 1,
    }),
  ];
  const [line] = underlyingStopLines("TSLA", account(rows, []));

  expect(line).toMatchObject({ modifiable: false, lockReason: "Partly filled: it has already triggered" });
});
