import { describe, expect, test } from "vitest";
import {
  contractNotices,
  contractPrice,
  drawingKeyOf,
  entryLevel,
  foldSpot,
  positionClosed,
  contractOfChart,
  contractTargetOf,
  type ChartContract,
} from "./contractChart.ts";
import type { Interval } from "./interval.ts";
import type { AccountMessage, Candle, PositionRow } from "./types.ts";

const TARGET: ChartContract = {
  conId: 712345,
  name: "SPY 06 Nov 26 650 C",
  symbol: "SPY",
  over: "SPY",
};

// 2026-11-09 09:30 ET (14:30 UTC), 5-minute candles
const OPEN = Date.UTC(2026, 10, 9, 14, 30) / 1000;
function candle(time: number, price: number): Candle {
  return { time, open: price, high: price, low: price, close: price, volume: 10 };
}

describe("entryLevel", () => {
  test("is a labelled line at the average entry price", () => {
    const level = entryLevel(4.2);
    expect(level.price).toBe(4.2);
    expect(level.title).toBe("Avg entry");
    expect(level.label).toBe("Avg entry 4.20");
  });
});

describe("foldSpot", () => {
  test("moves the close of the candle the price falls in, widening its range", () => {
    const candles = [candle(OPEN, 4)];
    const [folded] = foldSpot(candles, 4.5, OPEN + 60, "5m");
    expect(folded).toEqual({ ...candles[0], high: 4.5, close: 4.5 });
    const [lower] = foldSpot(candles, 3.5, OPEN + 120, "5m");
    expect(lower).toMatchObject({ low: 3.5, close: 3.5, high: 4, open: 4 });
  });

  test("opens the next candle when the price is past the last one, in the same session", () => {
    const folded = foldSpot([candle(OPEN, 4)], 4.8, OPEN + 330, "5m");
    expect(folded).toHaveLength(2);
    expect(folded[1]).toEqual({
      time: OPEN + 300,
      open: 4.8,
      high: 4.8,
      low: 4.8,
      close: 4.8,
      volume: 0,
    });
  });

  test("opens a candle with no volume counted (0) where the history has volume, none where it has none", () => {
    expect(foldSpot([candle(OPEN, 4)], 4.8, OPEN + 330, "5m")[1].volume).toBe(0);
    const midpoint = { ...candle(OPEN, 4), volume: null };
    expect(foldSpot([midpoint], 4.8, OPEN + 330, "5m")[1].volume).toBeNull();
  });

  test("skips empty candles to the one the price falls in", () => {
    const folded = foldSpot([candle(OPEN, 4)], 4.8, OPEN + 17 * 60, "5m");
    expect(folded.at(-1)?.time).toBe(OPEN + 900);
  });

  test("opens the next candle where IB does, on the clock and not an interval after the 9:30 one", () => {
    const first = [candle(OPEN, 4)];
    const next = (minutes: number, interval: Interval) =>
      foldSpot(first, 5, OPEN + minutes * 60, interval).map((c) => (c.time - OPEN) / 60);
    expect(next(29, "1h")).toEqual([0]);
    expect(next(31, "1h")).toEqual([0, 30]);
    expect(next(11, "20m")).toEqual([0, 10]);
    expect(next(100, "4h")).toEqual([0, 90]);
    // A later day's first is the open's, then the clock's
    expect(next(24 * 60 + 5, "1h")).toEqual([0, 24 * 60]);
    expect(next(24 * 60 + 45, "1h")).toEqual([0, 24 * 60 + 30]);
    expect(next(300, "1d")).toEqual([0]);
  });

  test("ignores a price after the close", () => {
    const last = candle(OPEN + 6 * 3600 + 25 * 60, 4); // 15:55
    const candles = [last];
    expect(foldSpot(candles, 5, last.time + 300, "5m")).toBe(candles);
    expect(foldSpot(candles, 5, last.time + 86_400 + 300, "5m")).toBe(candles);
  });

  test("ignores a price after the close even where the last candle is long enough to hold it", () => {
    const candles = [candle(OPEN + 3600 * 5, 4)]; // 14:30, a 1h candle
    expect(foldSpot(candles, 5, OPEN + 6.5 * 3600 + 60, "1h")).toBe(candles);
    expect(foldSpot(candles, 5, OPEN + 6 * 3600, "1h")).not.toBe(candles);
  });

  test("opens a candle in the regular session of a later day", () => {
    const candles = [candle(OPEN, 4)]; // Monday 09:30
    const nextOpen = OPEN + 86_400; // Tuesday 09:30
    const folded = foldSpot(candles, 5, nextOpen + 60, "5m");
    expect(folded).toHaveLength(2);
    expect(folded[1]).toMatchObject({ time: nextOpen, open: 5, close: 5, volume: 0 });
    // pre-market of that day, or after its close: nothing
    expect(foldSpot(candles, 5, nextOpen - 3600, "5m")).toBe(candles);
    expect(foldSpot(candles, 5, nextOpen + 7 * 3600, "5m")).toBe(candles);
  });

  test("ignores a price before the last candle, and does nothing with no candles", () => {
    const candles = [candle(OPEN, 4)];
    expect(foldSpot(candles, 9, OPEN - 10, "5m")).toBe(candles);
    expect(foldSpot([], 9, OPEN, "5m")).toEqual([]);
  });

  test("leaves the given candles as they were", () => {
    const candles = [candle(OPEN, 4)];
    foldSpot(candles, 5, OPEN + 10, "5m");
    expect(candles[0].close).toBe(4);
  });
});

function accountWith(ids: number[], stale = false) {
  return {
    type: "account",
    available: true,
    stale,
    positions: ids.map((id) => ({ id }) as PositionRow),
  } as unknown as AccountMessage;
}

describe("positionClosed", () => {
  test("is false while the position is among the account's", () => {
    expect(positionClosed(TARGET, accountWith([1, 712345]))).toBe(false);
  });

  test("is true once the account no longer lists it", () => {
    expect(positionClosed(TARGET, accountWith([1]))).toBe(true);
  });

  test("is false while the account is stale: its positions are being reloaded", () => {
    expect(positionClosed(TARGET, accountWith([1], true))).toBe(false);
    expect(positionClosed(TARGET, accountWith([], true))).toBe(false);
  });

  test("is false while nothing is known of the account", () => {
    expect(positionClosed(TARGET, null)).toBe(false);
    const none = { type: "account", available: false, stale: false, account: null } as AccountMessage;
    expect(positionClosed(TARGET, none)).toBe(false);
  });
});

describe("contractNotices", () => {
  test("says the position closed, in English", () => {
    expect(contractNotices({ closed: true })).toEqual(["Position closed"]);
  });

  test("says nothing while it is open", () => {
    expect(contractNotices({ closed: false })).toEqual([]);
  });
});

describe("contractOfChart", () => {
  test("opened over a chart showing another ticker than its underlying", () => {
    const over = { ...TARGET, over: "QQQ" };
    expect(contractOfChart({ symbol: "QQQ", contract: over })).toBe(over);
    expect(contractOfChart({ symbol: "SPY", contract: over })).toBeNull();
  });

  test("is the chart's contract while it still shows the ticker it was opened over", () => {
    expect(contractOfChart({ symbol: "SPY", contract: TARGET })).toBe(TARGET);
  });

  test("is dropped once the chart's ticker changed, however it changed", () => {
    expect(contractOfChart({ symbol: "IWM", contract: TARGET })).toBeNull();
  });

  test("is none when there is none", () => {
    expect(contractOfChart({ symbol: "SPY", contract: null })).toBeNull();
  });
});

describe("contractTargetOf", () => {
  test("reads a valid target back", () => {
    expect(contractTargetOf(JSON.parse(JSON.stringify(TARGET)))).toEqual(TARGET);
  });

  test("is null for anything else", () => {
    expect(contractTargetOf(null)).toBeNull();
    expect(contractTargetOf("x")).toBeNull();
    expect(contractTargetOf({ ...TARGET, conId: 1.5 })).toBeNull();
    expect(contractTargetOf({ ...TARGET, name: "" })).toBeNull();
    expect(contractTargetOf({ ...TARGET, symbol: 3 })).toBeNull();
    expect(contractTargetOf({ ...TARGET, over: "" })).toBeNull();
  });
});

describe("contractPrice", () => {
  const candles = [candle(OPEN, 4.1), candle(OPEN + 300, 4.3)];

  test("is the live price once it arrives", () => {
    expect(contractPrice({ conId: 712345, price: 4.55 }, 712345, candles)).toBe(4.55);
  });

  test("is the last candle's close until then", () => {
    expect(contractPrice(null, 712345, candles)).toBe(4.3);
  });

  test("ignores a live price heard for another contract", () => {
    expect(contractPrice({ conId: 999, price: 9 }, 712345, candles)).toBe(4.3);
  });

  test("is null with neither a price nor candles", () => {
    expect(contractPrice(null, 712345, [])).toBeNull();
    expect(contractPrice(null, null, candles)).toBeNull();
  });
});

describe("drawingKeyOf", () => {
  test("a contract's drawings are kept under its own key, apart from its underlying's", () => {
    expect(drawingKeyOf({ conId: 123456 })).toBe("opt:123456");
    expect(drawingKeyOf({ conId: 123456 })).not.toBe("SPY");
  });
});
