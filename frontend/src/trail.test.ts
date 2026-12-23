import { describe, expect, test } from "vitest";
import {
  editFormOf,
  editOf,
  placePath,
  readTrailSettings,
  startPriceOf,
  switchMode,
  trailRequestOf,
  trailsShown,
  typedValue,
} from "./trail.ts";
import type { TrailRow } from "./types.ts";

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
  ...over,
});

describe("the panel's settings", () => {
  test("from the factory: in $, with nothing typed, starting now", () => {
    expect(readTrailSettings(undefined)).toEqual({ mode: "$", values: { $: "", "%": "" }, start: "now" });
  });

  test("what was last used is kept, and junk dropped", () => {
    const kept = { mode: "%", values: { $: "0.80", "%": "2" }, start: "price" };
    expect(readTrailSettings(kept)).toEqual(kept);
    expect(readTrailSettings({ mode: "atr", values: { $: 3 } })).toEqual(readTrailSettings(null));
  });

  test("nothing typed leaves the distance to the click; a typed value counts, of its mode", () => {
    expect(typedValue({ mode: "$", values: { $: " ", "%": "2" }, start: "now" })).toBeNull();
    expect(typedValue({ mode: "%", values: { $: "", "%": "2" }, start: "now" })).toBe(2);
    expect(typedValue({ mode: "$", values: { $: "0.8", "%": "" }, start: "now" })).toBe(0.8);
  });

  test("a value that can't trail is not a number", () => {
    for (const $ of ["0", "-1", "a"]) expect(typedValue({ mode: "$", values: { $, "%": "" }, start: "now" })).toBeNaN();
    expect(typedValue({ mode: "%", values: { $: "", "%": "100" }, start: "now" })).toBeNaN();
  });
});

describe("what a click sends", () => {
  test("the price followed, the settings and the chart's interval", () => {
    const settings = { mode: "%" as const, values: { $: "", "%": "1.5" }, start: "now" as const };
    expect(trailRequestOf({ price: 99.5, quantity: 5 }, settings, false, "15m")).toEqual({
      quantity: 5,
      source: "share",
      price: 99.5,
      mode: "%",
      value: 1.5,
      interval: "15m",
      move: "live",
      start_price: null,
    });
    const request = trailRequestOf({ price: 2, quantity: 3 }, readTrailSettings(null), true, "5m");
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
    const request = trailRequestOf({ price: 99, quantity: 5 }, settings, false, "5m", { text: "", last: 101.5 });
    expect(request.start_price).toBe(104);
  });
});

describe("editing a trail", () => {
  const form = editFormOf(row());

  test("the panel opens with what it has", () => {
    expect(form).toEqual({ mode: "$", value: "1.2", start: "now", startText: "" });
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
