import { describe, expect, test } from "vitest";
import {
  editFormOf,
  editOf,
  handToIbRefusal,
  placePath,
  readTrailSettings,
  startPriceOf,
  switchMode,
  trailIntervalOf,
  trailRequestOf,
  trailsShown,
  trailToast,
  typedValue,
  usesCandles,
} from "./trail.ts";
import type { TrailRow } from "./types.ts";

const NONE = { $: "", "%": "", atr: "", candles: "" };

const row = (over: Partial<TrailRow> = {}): TrailRow => ({
  con_id: 1,
  symbol: "SPY",
  source: "share",
  below: true,
  mode: "$",
  value: 1.2,
  interval: "5m",
  move: "live",
  start_price: null,
  state: "trailing",
  pause_reason: null,
  lost: false,
  stop: 612.4,
  distance: 1.2,
  quantity: 5,
  path: [[1000, 612.4]],
  user_stop: 612.4,
  ...over,
});

describe("the panel's settings", () => {
  test("from the factory: in $, with nothing typed, starting now", () => {
    expect(readTrailSettings(undefined)).toEqual({ mode: "$", values: NONE, move: "live", start: "now" });
  });

  test("what was last used is kept, and junk dropped", () => {
    const kept = { mode: "atr", values: { $: "0.80", "%": "2", atr: "1.5", candles: "5" }, move: "close", start: "price" };
    expect(readTrailSettings(kept)).toEqual(kept);
    expect(readTrailSettings({ mode: "vwap", move: "never", values: { $: 3 } })).toEqual(readTrailSettings(null));
  });

  test("nothing typed leaves the distance to the click; a typed value counts, of its mode", () => {
    expect(typedValue({ mode: "$", values: { ...NONE, $: " ", "%": "2" }, move: "live", start: "now" })).toBeNull();
    expect(typedValue({ mode: "%", values: { ...NONE, "%": "2" }, move: "live", start: "now" })).toBe(2);
    expect(typedValue({ mode: "$", values: { ...NONE, $: "0.8" }, move: "live", start: "now" })).toBe(0.8);
  });

  test("a value that can't trail is not a number", () => {
    for (const $ of ["0", "-1", "a"]) expect(typedValue({ mode: "$", values: { ...NONE, $ }, move: "live", start: "now" })).toBeNaN();
    expect(typedValue({ mode: "%", values: { ...NONE, "%": "100" }, move: "live", start: "now" })).toBeNaN();
  });
});

describe("what a click sends", () => {
  test("the price followed, the settings and the chart's interval", () => {
    const settings = { ...readTrailSettings(null), mode: "%" as const, values: { ...NONE, "%": "1.5" } };
    expect(trailRequestOf({ price: 99.5, quantity: 5 }, settings, "share", "15m")).toEqual({
      quantity: 5,
      source: "share",
      price: 99.5,
      mode: "%",
      value: 1.5,
      interval: "15m",
      move: "live",
      start_price: null,
    });
    const request = trailRequestOf({ price: 2, quantity: 3 }, readTrailSettings(null), "premium", "5m");
    expect(request).toMatchObject({ source: "premium", mode: "$", value: null });
  });
});

describe("a trail that starts at a price", () => {
  const settings = { ...readTrailSettings(null), start: "price" as const };

  test("the typed one; with none, as far past the market as the stop is short of it", () => {
    expect(startPriceOf(settings, "105", 99, 101.5)).toBe(105);
    expect(startPriceOf(settings, " ", 99, 101.5)).toBe(104);
    expect(startPriceOf(settings, "", 101, 99)).toBe(97);
  });

  test("starting now it has none, whatever was typed", () => {
    expect(startPriceOf({ ...settings, start: "now" }, "105", 99, 101.5)).toBeNull();
  });

  test("one that isn't a price is not a number", () => {
    for (const typed of ["a", "0", "-3"]) expect(startPriceOf(settings, typed, 99, 101.5)).toBeNaN();
  });

  test("the click sends it", () => {
    const request = trailRequestOf({ price: 99, quantity: 5 }, settings, "share", "5m", { text: "", last: 101.5 });
    expect(request.start_price).toBe(104);
  });
});

describe("editing a trail", () => {
  const form = editFormOf(row());

  test("the panel opens with what it has", () => {
    expect(form).toEqual({ mode: "$", value: "1.2", move: "live", interval: "5m", start: "now", startText: "" });
    expect(editFormOf(row({ state: "waiting", start_price: 615 }))).toMatchObject({ start: "price", startText: "615" });
  });

  test("another mode starts with its own value: 1 %, or how far behind it is in $", () => {
    expect(switchMode(form, "%", row())).toMatchObject({ mode: "%", value: "1" });
    const percent = row({ mode: "%", value: 2, distance: 12.5 });
    expect(switchMode(editFormOf(percent), "$", percent)).toMatchObject({ mode: "$", value: "12.5" });
    expect(switchMode(switchMode(form, "%", row()), "$", row())).toEqual(form);
  });

  test("only what changed is sent, over the holding as shown", () => {
    expect(editOf(form, row(), 5)).toBeNull();
    expect(editOf({ ...form, value: "0.8" }, row(), 5)).toEqual({ quantity: 5, mode: "$", value: 0.8 });
    expect(editOf(switchMode(form, "%", row()), row(), -5)).toEqual({ quantity: -5, mode: "%", value: 1 });
  });

  test("a waiting one's start: moved, or dropped for now", () => {
    const waiting = row({ state: "waiting", start_price: 615 });
    const open = editFormOf(waiting);
    expect(editOf(open, waiting, 5)).toBeNull();
    expect(editOf({ ...open, startText: "616" }, waiting, 5)).toEqual({ quantity: 5, start_price: 616 });
    expect(editOf({ ...open, start: "now" }, waiting, 5)).toEqual({ quantity: 5, start_price: null });
  });

  test("what can't be sent says why", () => {
    expect(editOf({ ...form, value: "" }, row(), 5)).toEqual({ problem: "The trail's value must be above zero" });
    const waiting = row({ state: "waiting", start_price: 615 });
    expect(editOf({ ...editFormOf(waiting), startText: "x" }, waiting, 5)).toEqual({
      problem: "The trail's start must be a price above zero",
    });
  });
});

describe("trailing by candles", () => {
  const settings = (mode: "$" | "atr" | "candles", text = "", move: "live" | "close" = "live") => ({
    ...readTrailSettings(null),
    mode,
    move,
    values: { ...NONE, [mode]: text },
  });

  test("a number of candles is whole, one at least", () => {
    expect(typedValue(settings("candles", "3"))).toBe(3);
    for (const text of ["0", "2.5"]) expect(typedValue(settings("candles", text))).toBeNaN();
    expect(typedValue(settings("atr", "1.5"))).toBe(1.5);
  });

  test("candles move at the close, whatever the kept Move", () => {
    const click = { price: 99, quantity: 5 };
    expect(trailRequestOf(click, settings("candles"), "share", "15m")).toMatchObject({ value: null, move: "close" });
    expect(trailRequestOf(click, settings("atr", "", "close"), "share", "15m")).toMatchObject({ move: "close" });
    expect(trailRequestOf(click, settings("atr"), "share", "15m")).toMatchObject({ move: "live", interval: "15m" });
  });

  test("the interval is the chart's, 5m on a daily one, unless another is chosen", () => {
    expect(trailIntervalOf("15m", "")).toBe("15m");
    expect(trailIntervalOf("1d", "")).toBe("5m");
    expect(trailIntervalOf("1d", "1h")).toBe("1h");
    expect(trailRequestOf({ price: 99, quantity: 5 }, settings("atr"), "share", "1d").interval).toBe("5m");
  });

  test("a mode works from candles if it is ATR or Candles, or moves at the close", () => {
    expect(usesCandles("$", "live")).toBe(false);
    expect(usesCandles("%", "close")).toBe(true);
    expect(usesCandles("atr", "live")).toBe(true);
    expect(usesCandles("candles", "live")).toBe(true);
  });

  test("editing into them starts from 2 ATR or 3 candles", () => {
    const form = editFormOf(row());
    expect(switchMode(form, "atr", row()).value).toBe("2");
    expect(switchMode(form, "candles", row()).value).toBe("3");
    const candles = row({ mode: "candles", value: 4, distance: null, move: "close" });
    expect(switchMode(editFormOf(candles), "$", candles).value).toBe("");
    expect(editOf(switchMode(form, "candles", row()), row(), 5)).toEqual({
      quantity: 5,
      mode: "candles",
      value: 3,
      move: "close",
    });
  });

  test("the interval and Move are sent only when they change", () => {
    const atr = row({ mode: "atr", value: 2 });
    const open = editFormOf(atr);
    expect(editOf(open, atr, 5)).toBeNull();
    expect(editOf({ ...open, interval: "15m" }, atr, 5)).toEqual({ quantity: 5, interval: "15m" });
    expect(editOf({ ...open, move: "close" }, atr, 5)).toEqual({ quantity: 5, move: "close" });
    // Nothing of candles in it: the interval says nothing
    expect(editOf({ ...editFormOf(row()), interval: "15m" }, row(), 5)).toBeNull();
  });
});

describe("the trails a chart draws the path of", () => {
  const share = row();
  const premium = row({ con_id: 7, source: "premium" });
  const other = row({ con_id: 9, symbol: "QQQ" });

  test("a ticker's chart: its shares'", () => {
    expect(trailsShown([share, premium, other], null, "SPY")).toEqual([share]);
  });

  test("a contract's chart: the contract's", () => {
    expect(trailsShown([share, premium, other], { conId: 7 }, "SPY")).toEqual([premium]);
  });

  test("one on an option's underlying is the ticker chart's, its price being the ticker's", () => {
    const underlying = row({ con_id: 7, source: "underlying" });
    expect(trailsShown([share, underlying, other], null, "SPY")).toEqual([share, underlying]);
    expect(trailsShown([underlying], { conId: 7 }, "SPY")).toEqual([]);
  });
});

describe("the stepped path on the candles", () => {
  const candles = [{ time: 100 }, { time: 160 }, { time: 220 }, { time: 280 }];

  test("each stop holds until the next one, and the last until the last candle", () => {
    expect(placePath([[110, 10], [230, 11]], candles)).toEqual([
      { time: 100, price: 10 },
      { time: 220, price: 10 },
      { time: 220, price: 11 },
      { time: 280, price: 11 },
    ]);
  });

  test("what came before the first candle starts it at the stop in force then", () => {
    expect(placePath([[10, 9], [50, 10], [170, 11]], candles)).toEqual([
      { time: 100, price: 10 },
      { time: 160, price: 10 },
      { time: 160, price: 11 },
      { time: 280, price: 11 },
    ]);
  });

  test("moves within one candle are steps on it", () => {
    expect(placePath([[281, 10], [290, 11]], candles)).toEqual([
      { time: 280, price: 10 },
      { time: 280, price: 10 },
      { time: 280, price: 11 },
      { time: 280, price: 11 },
    ]);
  });

  test("no candles, no path", () => {
    expect(placePath([[1, 2]], [])).toEqual([]);
  });
});

describe("handToIbRefusal (Hand to IB)", () => {
  test("a trail that trails or is paused can go to IB", () => {
    expect(handToIbRefusal(row(), "open")).toBeNull();
    expect(handToIbRefusal(row({ state: "paused", pause_reason: "user" }), "open")).toBeNull();
  });

  test("not while it waits to start, saying why", () => {
    expect(handToIbRefusal(row({ state: "waiting", start_price: 615 }), "open")).toBe(
      "Hand to IB is offered once the trail has started",
    );
  });

  test("not on an Underlying stop, saying why", () => {
    expect(handToIbRefusal(row({ source: "underlying" }), "open")).toBe(
      "IB has no trailing stop that moves an Underlying stop",
    );
  });
});

describe("handToIbRefusal outside regular hours", () => {
  test("not shares, whose stop works now and IB's trailing one would not", () => {
    for (const session of ["pre", "post", "closed"] as const)
      expect(handToIbRefusal(row(), session)).toBe("IB only works a trailing stop in regular hours: hand it over then");
  });

  test("an option can: its stop does not work then either", () => {
    expect(handToIbRefusal(row({ source: "premium" }), "post")).toBeNull();
  });
});

describe("trailToast", () => {
  const notice = (event: "started" | "paused" | "lost" | "resumed") =>
    trailToast({ type: "trail_notice", con_id: 1, symbol: "SPY", event, text: "Trail on SPY paused" }, 3);

  test("a pause and a lost price are errors, which nothing takes off screen; the rest are not", () => {
    expect(notice("paused")).toEqual({ key: "trail:3", kind: "error", text: "Trail on SPY paused" });
    expect(notice("lost").kind).toBe("error");
    expect(notice("started").kind).toBe("info");
    expect(notice("resumed").kind).toBe("info");
  });
});
