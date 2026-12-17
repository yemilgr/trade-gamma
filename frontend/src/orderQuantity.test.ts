import { describe, expect, test } from "vitest";
import {
  alsoChanges,
  changesQuantity,
  quantityOf,
  quantityQuestion,
  resizeOf,
  uncoveredWarning,
} from "./orderQuantity.ts";
import type { AccountMessage, OrderRow, PositionRow } from "./types.ts";

const INSTRUMENT = { symbol: "SPY", sec_type: "STK", underlying: "SPY", expiry: "", strike: 0, right: "" };

let next = 1;
function order(over: Partial<OrderRow> = {}): OrderRow {
  const id = next++;
  return {
    ...INSTRUMENT,
    con_id: 1,
    id,
    order_id: id,
    parent_id: null,
    side: "SELL",
    qty: 2,
    type: "LMT",
    limit: 110,
    stop: null,
    trail_amount: null,
    trail_percent: null,
    tif: "GTC",
    status: "Submitted",
    modifiable: true,
    resizable: true,
    ...over,
  };
}
const stop = (over: Partial<OrderRow> = {}) => order({ type: "STP", limit: null, stop: 90, ...over });

function account(orders: OrderRow[], qty = 5): AccountMessage {
  const held = { ...INSTRUMENT, id: 1, qty } as PositionRow;
  return { available: true, orders, positions: qty ? [held] : [] } as unknown as AccountMessage;
}

describe("resizeOf", () => {
  test("an exit goes up to the holding less what other exits cover, a group once", () => {
    const target = order();
    const pair = [order({ oca_group: "g" }), stop({ oca_group: "g" })];
    const resize = resizeOf(target.id, account([target, ...pair]))!;
    expect(resize.max).toBe(3);
    expect(resize.rows).toEqual([target]);
    expect(alsoChanges(resize)).toBeNull();
  });

  test("an OCA pair changes together, the order asked about first", () => {
    const target = order({ oca_group: "g", qty: 5 });
    const other = stop({ oca_group: "g", qty: 5 });
    const resize = resizeOf(other.id, account([target, other]))!;
    expect(resize.rows.map((row) => row.id)).toEqual([other.id, target.id]);
    expect(resize.max).toBe(5);
    expect(alsoChanges(resize)).toBe("Changes together: SELL STP 90.00, SELL LMT 110.00");
  });

  test("a resting Bracket is an entry, with no maximum", () => {
    const entry = order({ side: "BUY", limit: 100 });
    const leg = order({ parent_id: entry.order_id });
    const resize = resizeOf(leg.id, account([entry, leg], 0))!;
    expect(resize.entry?.id).toBe(entry.id);
    expect(resize.max).toBeNull();
    expect(quantityOf("500", resize)).toEqual({ quantity: 500 });
  });

  test("the current quantity is what is left to fill", () => {
    const target = order({ qty: 4, remaining: 3 });
    expect(resizeOf(target.id, account([target]))!.current).toBe(3);
  });

  test("null once the order is gone", () => {
    expect(resizeOf(999, account([]))).toBeNull();
  });
});

describe("quantityOf", () => {
  const target = order();
  const resize = resizeOf(target.id, account([target]))!;

  test.each(["", "0", "-1", "1.5", "x"])("refuses %j", (text) => {
    expect(quantityOf(text, resize)).toEqual({ error: "Enter a whole number, 1 or more" });
  });

  test("refuses more than the maximum", () => {
    expect(quantityOf("6", resize)).toEqual({ error: "At most 5" });
    expect(quantityOf("5", resize)).toEqual({ quantity: 5 });
  });

  test("shrinking an order already past the maximum is allowed", () => {
    const big = order({ qty: 9 });
    expect(quantityOf("7", resizeOf(big.id, account([big]))!)).toEqual({ quantity: 7 });
  });

  test("an exit doesn't grow beside a partly filled Open with legs, whose stop covers what has filled", () => {
    const own = stop();
    const opening = (remaining: number) => order({ side: "BUY", limit: 100, qty: 5, remaining });
    const beside = (entry: OrderRow, ...legs: OrderRow[]) => resizeOf(own.id, account([own, entry, ...legs]))!;
    const partly = opening(3);
    const resize = beside(partly, stop({ parent_id: partly.order_id, qty: 5 }));
    expect(resize.max).toBe(2);
    expect(quantityOf("3", resize)).toEqual({
      error: "The holding has a partly filled Open: at most 2 until it fills or is cancelled",
    });
    expect(quantityOf("1", resize)).toEqual({ quantity: 1 });

    const unfilled = opening(5);
    expect(quantityOf("5", beside(unfilled, stop({ parent_id: unfilled.order_id })))).toEqual({ quantity: 5 });
    expect(quantityOf("5", beside(partly))).toEqual({ quantity: 5 });
  });

  test("the same quantity changes nothing", () => {
    expect(changesQuantity(2, resize)).toBe(false);
    expect(changesQuantity(3, resize)).toBe(true);
  });
});

describe("texts", () => {
  test("the question names the instrument", () => {
    const target = order();
    expect(quantityQuestion(resizeOf(target.id, account([target]))!)).toContain("SPY");
  });

  test("warns of what a smaller stop leaves uncovered, other stops counted", () => {
    const target = stop({ qty: 5 });
    const resize = resizeOf(target.id, account([target]))!;
    expect(uncoveredWarning(3, resize)).toBe("2 of 5 would be left without a stop");
    expect(uncoveredWarning(5, resize)).toBeNull();
    const second = stop({ qty: 2 });
    expect(uncoveredWarning(3, resizeOf(target.id, account([target, second]))!)).toBeNull();
  });

  test("a take profit alone warns of nothing", () => {
    const target = order();
    expect(uncoveredWarning(1, resizeOf(target.id, account([target]))!)).toBeNull();
  });
});

test("an Underlying stop is a stop of the holding, named by its price", () => {
  const watching = order({ type: "MKT", limit: null, underlying_stop: { price: 396, above: false }, oca_group: "g", qty: 5 });
  const target = order({ oca_group: "g", qty: 5 });
  const resize = resizeOf(watching.id, account([watching, target]))!;
  expect(alsoChanges(resize)).toBe("Changes together: SELL Stop · SPY ≤ 396.00, SELL LMT 110.00");
  expect(uncoveredWarning(3, resize)).toBe("2 of 5 would be left without a stop");
});
