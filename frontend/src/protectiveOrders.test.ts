import { describe, expect, test } from "vitest";
import {
  armRefusal,
  barAt,
  failureNotice,
  holdingOf,
  nextArmed,
  protectConfirm,
  protectDetail,
  protectQuestion,
  protectionOf,
  refusalNotice,
  requestOf,
  trailDistance,
  type Protection,
} from "./protectiveOrders.ts";
import type { AccountMessage, PositionRow, TrailPreview } from "./types.ts";

const SPY: PositionRow = {
  id: 756733,
  symbol: "SPY",
  sec_type: "STK",
  underlying: null,
  expiry: null,
  strike: null,
  right: null,
  qty: 10,
  avg_price: 100,
  cost: 1000,
  market_value: 1015,
  unrealized: 15,
  unrealized_pct: 1.5,
  realized: null,
  realized_pct: null,
};
const CALL: PositionRow = {
  ...SPY,
  id: 800650,
  sec_type: "OPT",
  underlying: "SPY",
  expiry: "20261106",
  strike: 650,
  right: "C",
  qty: 2,
  avg_price: 2.5,
  market_value: 800,
  unrealized: 300,
};

function long(over: Partial<Protection> = {}): Protection {
  return { ...protectionOf(SPY, "SPY")!, ...over };
}
function short(over: Partial<Protection> = {}): Protection {
  return { ...protectionOf({ ...SPY, qty: -10, market_value: -990, unrealized: 10 }, "SPY")!, ...over };
}

describe("protectionOf", () => {
  test("a long share holding: the market price is its market value per share", () => {
    expect(protectionOf(SPY, "SPY")).toEqual({
      id: 756733,
      name: "SPY",
      quantity: 10,
      long: true,
      option: false,
      index: false,
      last: 101.5,
    });
  });

  test("a short holds the same positive price", () => {
    const p = protectionOf({ ...SPY, qty: -10, market_value: -990, unrealized: 10 }, "SPY")!;
    expect(p.long).toBe(false);
    expect(p.last).toBe(99);
  });

  test("an option's market value is per contract, its multiplier left out", () => {
    const p = protectionOf(CALL, "SPY 06 Nov 26 650 C")!;
    expect(p.option).toBe(true);
    expect(p.last).toBe(4);
  });

  test("an index option is flagged for its nickel tick", () => {
    expect(protectionOf({ ...CALL, symbol: "SPX" }, "SPX")!.index).toBe(true);
  });

  test("nothing to protect: no holding, a short option, a fractional quantity", () => {
    expect(protectionOf(undefined, "SPY")).toBeNull();
    expect(protectionOf({ ...CALL, qty: -1, market_value: -400 }, "x")).toBeNull();
    expect(protectionOf({ ...SPY, qty: 1.5 }, "SPY")).toBeNull();
  });

  test("the market price is the live P&L's, the portfolio's value lagging behind it", () => {
    // 2 calls bought at 0.9146, at 1.03 while the portfolio still has them at 0.9017
    const call = { ...CALL, avg_price: 0.9146, cost: 182.92, market_value: 180.34, unrealized: 23.08 };
    const p = protectionOf(call, "x")!;
    expect(p.last).toBeCloseTo(1.03, 4);
    expect(barAt("stop", 0.95, p)!.valid).toBe(true);
    // With no P&L yet, the portfolio's
    expect(protectionOf({ ...call, unrealized: null }, "x")!.last).toBeCloseTo(0.9017, 4);
  });

  test("no market value, no market price", () => {
    expect(protectionOf({ ...SPY, market_value: null, unrealized: null }, "SPY")!.last).toBeNull();
  });
});

describe("armRefusal", () => {
  test("arms where lines are drawn with a holding that has a price", () => {
    expect(armRefusal("stop", true, long())).toBeNull();
  });

  test("says why not: another chart, no holding, no price", () => {
    expect(armRefusal("stop", false, long())).toMatch(/latest session/);
    expect(armRefusal("take_profit", true, null)).toBe("There is no holding here to place a take profit on");
    expect(armRefusal("trail", true, long({ last: null }))).toBe("SPY has no market price yet");
  });
});

describe("barAt: the side rule against the market", () => {
  test("a long's stop is below the market, a tick away at least", () => {
    expect(barAt("stop", 99, long()).valid).toBe(true);
    expect(barAt("stop", 101.49, long()).valid).toBe(true);
    expect(barAt("stop", 101.5, long()).valid).toBe(false);
    expect(barAt("stop", 102, long()).reason).toBe("A stop must be below the market (101.50)");
  });

  test("a long's take profit is above the market", () => {
    expect(barAt("take_profit", 105, long()).valid).toBe(true);
    expect(barAt("take_profit", 101.51, long()).valid).toBe(true);
    expect(barAt("take_profit", 101.5, long()).valid).toBe(false);
    expect(barAt("take_profit", 100, long()).reason).toBe("A take profit must be above the market (101.50)");
  });

  test("a short is the other way round", () => {
    expect(barAt("stop", 101, short()).valid).toBe(true);
    expect(barAt("stop", 98, short()).valid).toBe(false);
    expect(barAt("take_profit", 97, short()).valid).toBe(true);
    expect(barAt("take_profit", 99.5, short()).valid).toBe(false);
  });

  test("a stop above the average price but below the market locks profit and is valid", () => {
    const p = long({ last: 105 });
    expect(barAt("stop", 103, p).valid).toBe(true);
  });

  test("a trail starts on the loss side too", () => {
    expect(barAt("trail", 99.5, long()).valid).toBe(true);
    expect(barAt("trail", 102, long()).reason).toBe("A trailing stop must be below the market (101.50)");
  });

  test("with no market price nothing is valid", () => {
    const bar = barAt("stop", 99, long({ last: null }));
    expect(bar.valid).toBe(false);
    expect(bar.reason).toBe("SPY has no market price yet");
  });
});

describe("barAt: tick and label", () => {
  test("a share's price is snapped to the cent", () => {
    expect(barAt("stop", 99.004, long()).price).toBe(99);
    expect(barAt("stop", 99.006, long()).price).toBe(99.01);
  });

  test("an option's to the cent, an index option's over $3 to the nickel", () => {
    const call = protectionOf(CALL, "c")!;
    expect(barAt("stop", 3.524, call).price).toBe(3.52);
    const spx = protectionOf({ ...CALL, symbol: "SPX", market_value: 1000, unrealized: 500 }, "spx")!;
    expect(barAt("stop", 7.52, spx).price).toBe(7.5);
    expect(barAt("stop", 2.52, spx).price).toBe(2.52);
  });

  test("never below a cent", () => {
    expect(barAt("stop", -3, long()).price).toBe(0.01);
  });

  test("a trail's label has a typed value over the click's distance", () => {
    const typed = (mode: "$" | "%" | "atr" | "candles", text: string) =>
      long({ trail: { mode, values: { $: "", "%": "", atr: "", candles: "", [mode]: text }, move: "live", start: "now" } });
    expect(barAt("trail", 99.5, typed("atr", "")).label).toBe("TRAIL 99.50 · 2 ATR");
    expect(barAt("trail", 99.5, typed("candles", "4")).label).toBe("TRAIL 99.50 · 4 candles");
    expect(barAt("trail", 99.5, typed("$", "")).label).toBe("TRAIL 99.50 · 2.00");
    expect(barAt("trail", 99.5, typed("$", "0.8")).label).toBe("TRAIL 99.50 · 0.80");
    expect(barAt("trail", 99.5, typed("%", "2")).label).toBe("TRAIL 99.50 · 2%");
    expect(barAt("trail", 99.5, typed("%", "200"))).toMatchObject({
      valid: false,
      reason: "The trail's value must be above zero and under 100",
    });
  });

  test("a trail whose typed start is no price can't be placed", () => {
    const trail = { mode: "$" as const, values: { $: "", "%": "", atr: "", candles: "" }, move: "live" as const, start: "price" as const };
    expect(barAt("trail", 99.5, long({ trail, trailStart: "x" }))).toMatchObject({
      valid: false,
      reason: "The trail's start must be a price above zero",
    });
    expect(barAt("trail", 99.5, long({ trail, trailStart: "" })).valid).toBe(true);
  });

  test("the label has the kind and the price, a trail also its distance", () => {
    expect(barAt("stop", 99, long()).label).toBe("STOP 99.00");
    expect(barAt("take_profit", 105, long()).label).toBe("TP 105.00");
    expect(barAt("trail", 99.5, long()).label).toBe("TRAIL 99.50 · 2.00");
  });
});

describe("trailDistance", () => {
  test("last minus the start, for a long or a short", () => {
    expect(trailDistance(99.5, long())).toBe(2);
    expect(trailDistance(100.5, short())).toBe(1.5);
  });

  test("an index option's on the coarser tick of the start and the market", () => {
    const spx = protectionOf({ ...CALL, symbol: "SPX", market_value: 1000, unrealized: 500 }, "spx")!;
    // last 5.00, start 2.97: the nickel of the market, not the cent
    expect(trailDistance(2.97, spx)).toBe(2.05);
  });
});

describe("requestOf and refusalNotice", () => {
  test("a valid bar makes the request with the quantity as shown", () => {
    expect(requestOf(barAt("stop", 99, long()), long())).toEqual({ kind: "stop", price: 99, quantity: 10 });
  });

  test("an invalid one makes none, and says why", () => {
    const bar = barAt("stop", 102, long());
    expect(requestOf(bar, long())).toBeNull();
    expect(refusalNotice(bar, long())).toBe(
      "Couldn't place the stop on SPY: A stop must be below the market (101.50)",
    );
  });
});

describe("nextArmed", () => {
  test("a shortcut arms its kind, the same one again cancels, another switches", () => {
    expect(nextArmed(null, "stop")).toBe("stop");
    expect(nextArmed("stop", "stop")).toBeNull();
    expect(nextArmed("stop", "trail")).toBe("trail");
  });
});

describe("holdingOf", () => {
  const account = { available: true, positions: [SPY, CALL], orders: [] } as unknown as AccountMessage;

  test("a contract chart's holding is the contract's", () => {
    expect(holdingOf(account, { conId: CALL.id }, "SPY")).toBe(CALL);
  });

  test("a ticker chart's is the shares of its symbol, not an option on it", () => {
    expect(holdingOf(account, null, "SPY")).toBe(SPY);
    expect(holdingOf(account, null, "QQQ")).toBeUndefined();
  });

  test("none without the account", () => {
    expect(holdingOf(null, null, "SPY")).toBeUndefined();
    expect(holdingOf({ available: false } as AccountMessage, null, "SPY")).toBeUndefined();
  });
});

describe("the LIVE confirmation", () => {
  const preview = (over: Partial<TrailPreview>): TrailPreview => ({
    eligible: true,
    reason: null,
    price: 99,
    quantity: 10,
    last: 101.5,
    action: "create",
    distance: null,
    replaces: null,
    ...over,
  });

  test("asks about the order, its price and the holding", () => {
    expect(protectQuestion({ kind: "stop", price: 99, quantity: 10 }, long())).toBe(
      "Place a stop on SPY at 99.00?",
    );
    expect(protectConfirm("trail")).toBe("Place trailing stop");
  });

  test("says what a stop or a take profit will do", () => {
    expect(protectDetail(preview({}), "stop")).toBe("Creates a stop at 99.00 for the whole holding");
    expect(protectDetail(preview({ price: 105, action: "move" }), "take_profit")).toBe(
      "Moves the take profit to 105.00",
    );
    expect(protectDetail(preview({ action: "replace", replaces: "trail" }), "stop")).toBe(
      "Replaces its trailing stop with a stop at 99.00",
    );
  });

  test("says what a trail will do, how far behind, and that the app will move it", () => {
    const moved = "The app will then move this stop by itself, only in your favor";
    expect(protectDetail(preview({ price: 99.5, distance: 2 }), "trail")).toBe(
      `Creates a stop at 99.50 for the whole holding. Trails 2.00 behind the price. ${moved}`,
    );
    const percent = preview({ price: 99.5, distance: 2, action: "replace", replaces: "stop", value: 2 });
    expect(protectDetail(percent, "trail", { mode: "%", move: "live", interval: "5m" })).toBe(
      `Replaces its stop with a stop at 99.50. Trails 2% behind the price. ${moved}`,
    );
  });

  test("says what an ATR or a candles trail will do, and at which candles", () => {
    const moved = "The app will then move this stop by itself, only in your favor";
    const atr = preview({ price: 99.5, distance: 1.6, value: 2 });
    expect(protectDetail(atr, "trail", { mode: "atr", move: "live", interval: "15m" })).toBe(
      `Creates a stop at 99.50 for the whole holding. Trails 2× the 15m candle ATR (1.60) behind the price. ${moved}`,
    );
    const candles = preview({ price: 99.5, distance: null, value: 3 });
    expect(protectDetail(candles, "trail", { mode: "candles", move: "close", interval: "5m" })).toBe(
      `Creates a stop at 99.50 for the whole holding. Trails the low of the last 3 closed 5m candles. ${moved}`,
    );
    expect(protectDetail({ ...candles, quantity: -10 }, "trail", { mode: "candles", move: "close", interval: "5m" })).toContain(
      "Trails the high of the last 3 closed 5m candles",
    );
    expect(protectDetail(preview({ price: 99.5, distance: 2 }), "trail", { mode: "$", move: "close", interval: "5m" })).toContain(
      "Trails 2.00 behind each 5m candle's close",
    );
  });

  test("names the Underlying stop it replaces, at its price of the underlying", () => {
    const replacing = { action: "replace", replaces: null } as const;
    expect(protectDetail(preview({ ...replacing, replaces_underlying: [396] }), "stop")).toBe(
      "Replaces the underlying stop at 396.00 with a stop at 99.00",
    );
    expect(protectDetail(preview({ ...replacing, price: 99.5, distance: 2, replaces_underlying: [396] }), "trail")).toBe(
      "Replaces the underlying stop at 396.00 with a stop at 99.50. Trails 2.00 behind the price. The app will then move this stop by itself, only in your favor",
    );
    expect(protectDetail(preview({ action: "replace", replaces: "trail", replaces_underlying: [396, 394] }), "stop")).toBe(
      "Replaces its trailing stop and the underlying stops at 396.00 and 394.00 with a stop at 99.00",
    );
    expect(protectDetail(preview({ action: "replace", replaces: "stop", replaces_underlying: [] }), "stop")).toBe(
      "Replaces its stop with a stop at 99.00",
    );
  });

  test("says the target that goes with the Underlying stop (spec 75)", () => {
    const replacing = { action: "replace", replaces: null, replaces_underlying: [396], drops_targets: [402] } as const;
    expect(protectDetail(preview({ ...replacing, replaces_underlying: [396], drops_targets: [402] }), "stop")).toBe(
      "Replaces the underlying stop at 396.00 and its target at 402.00 with a stop at 99.00",
    );
    const over = preview({ action: "replace", price: 397, cancels: ["stop", "underlying stop"], drops_targets: [402] });
    expect(protectDetail(over, "underlying_stop")).toBe(
      "Replaces its stop and underlying stop with an underlying stop at 397.00 for the whole holding, without the target at 402.00",
    );
  });

  test("says what is resent in the OCA group, for the LIVE dialog", () => {
    expect(protectDetail(preview({ resends: ["take profit"] }), "stop")).toBe(
      "Creates a stop at 99.00 for the whole holding. The take profit is resent",
    );
    expect(protectDetail(preview({ resends: ["stop"] }), "take_profit")).toBe(
      "Creates a take profit at 99.00 for the whole holding. The stop is resent",
    );
    expect(protectDetail(preview({ resends: [] }), "stop")).toBe("Creates a stop at 99.00 for the whole holding");
    expect(protectDetail(preview({ resends: ["take profit"], note: "Pre-market: a stop limit" }), "stop")).toBe(
      "Creates a stop at 99.00 for the whole holding. The take profit is resent. Pre-market: a stop limit",
    );
  });

  test("the notice of a refusal names the order, the holding and the reason", () => {
    expect(failureNotice("take_profit", long(), "IB is disconnected")).toBe(
      "Couldn't place the take profit on SPY: IB is disconnected",
    );
  });
});
