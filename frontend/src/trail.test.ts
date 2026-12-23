import { describe, expect, test } from "vitest";
import { placePath, readTrailSettings, trailRequestOf, trailsShown, typedValue } from "./trail.ts";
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
  test("from the factory: in $, with nothing typed", () => {
    expect(readTrailSettings(undefined)).toEqual({ mode: "$", values: { $: "", "%": "" } });
  });

  test("what was last used is kept, and junk dropped", () => {
    const kept = { mode: "%", values: { $: "0.80", "%": "2" } };
    expect(readTrailSettings(kept)).toEqual(kept);
    expect(readTrailSettings({ mode: "atr", values: { $: 3 } })).toEqual(readTrailSettings(null));
  });

  test("nothing typed leaves the distance to the click; a typed value counts, of its mode", () => {
    expect(typedValue({ mode: "$", values: { $: " ", "%": "2" } })).toBeNull();
    expect(typedValue({ mode: "%", values: { $: "", "%": "2" } })).toBe(2);
    expect(typedValue({ mode: "$", values: { $: "0.8", "%": "" } })).toBe(0.8);
  });

  test("a value that can't trail is not a number", () => {
    for (const $ of ["0", "-1", "a"]) expect(typedValue({ mode: "$", values: { $, "%": "" } })).toBeNaN();
    expect(typedValue({ mode: "%", values: { $: "", "%": "100" } })).toBeNaN();
  });
});

describe("what a click sends", () => {
  test("the price followed, the settings and the chart's interval", () => {
    const settings = { mode: "%" as const, values: { $: "", "%": "1.5" } };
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
