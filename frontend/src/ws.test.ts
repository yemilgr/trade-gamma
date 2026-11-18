import { describe, expect, test } from "vitest";
import {
  distinctSubscriptions,
  chainWatchMessage,
  entryWatchMessage,
  hear,
  internalsWatchMessage,
  subscribeMessage,
  subscriptionsKey,
} from "./ws.ts";

describe("contract subscriptions", () => {
  test("go in the subscribe message beside the tickers', in order", () => {
    expect(
      JSON.parse(subscribeMessage([{ symbol: "SPY", interval: "5m" }, { con_id: 712345 }])),
    ).toEqual({
      type: "subscribe",
      subscriptions: [{ symbol: "SPY", interval: "5m" }, { con_id: 712345 }],
    });
  });

  test("are kept once, and the same whatever their order", () => {
    expect(distinctSubscriptions([{ con_id: 1 }, { con_id: 1 }, { con_id: 2 }])).toEqual([
      { con_id: 1 },
      { con_id: 2 },
    ]);
    expect(subscriptionsKey([{ con_id: 2 }, { symbol: "SPY", interval: "1m" }])).toBe(
      subscriptionsKey([{ symbol: "SPY", interval: "1m" }, { con_id: 2 }]),
    );
  });
});

describe("hear", () => {
  test("is IB coming back", () => {
    expect(hear("ib-disconnected", "active", false)).toEqual({
      heard: "active",
      comesBack: true,
    });
  });

  test("is the backend coming back", () => {
    expect(hear("no-backend", "active", false)).toEqual({
      heard: "active",
      comesBack: true,
    });
  });

  test("is not the backend first answering, while the first load is under way", () => {
    expect(hear(null, "active", false)).toEqual({
      heard: "active",
      comesBack: false,
    });
  });

  test("is the backend first answering after the first load failed", () => {
    expect(hear(null, "active", true)).toEqual({
      heard: "active",
      comesBack: true,
    });
  });

  test("hears nothing of the socket before the backend first answers", () => {
    // The socket starts as no-backend: the backend answering then isn't it coming back
    expect(hear(null, "no-backend", false)).toEqual({
      heard: null,
      comesBack: false,
    });
    expect(hear(null, "no-backend", true)).toEqual({
      heard: null,
      comesBack: false,
    });
  });

  test("is not IB or the backend going away", () => {
    expect(hear("active", "ib-disconnected", false)).toEqual({
      heard: "ib-disconnected",
      comesBack: false,
    });
    expect(hear("ib-disconnected", "no-backend", true)).toEqual({
      heard: "no-backend",
      comesBack: false,
    });
    expect(hear(null, "ib-disconnected", true)).toEqual({
      heard: "ib-disconnected",
      comesBack: false,
    });
  });

  test("is not a status heard again", () => {
    expect(hear("active", "active", true)).toEqual({
      heard: "active",
      comesBack: false,
    });
  });
});

describe("subscribeMessage", () => {
  test("declares the whole list of what the page watches", () => {
    expect(
      JSON.parse(subscribeMessage([{ symbol: "SPY", interval: "5m" }])),
    ).toEqual({
      type: "subscribe",
      subscriptions: [{ symbol: "SPY", interval: "5m" }],
    });
  });

  test("declares nothing watched as an empty list", () => {
    expect(JSON.parse(subscribeMessage([]))).toEqual({
      type: "subscribe",
      subscriptions: [],
    });
  });
});

describe("distinctSubscriptions", () => {
  test("is each ticker and interval the charts have once, in their order", () => {
    expect(
      distinctSubscriptions([
        { symbol: "SPY", interval: "5m" },
        { symbol: "QQQ", interval: "5m" },
        { symbol: "SPY", interval: "5m" },
        { symbol: "SPY", interval: "1m" },
      ]),
    ).toEqual([
      { symbol: "SPY", interval: "5m" },
      { symbol: "QQQ", interval: "5m" },
      { symbol: "SPY", interval: "1m" },
    ]);
  });
});

describe("subscriptionsKey", () => {
  test("is the same for the same subscriptions in another order or repeated, so none is sent again", () => {
    const key = subscriptionsKey([
      { symbol: "SPY", interval: "5m" },
      { symbol: "QQQ", interval: "1m" },
    ]);
    expect(
      subscriptionsKey([
        { symbol: "QQQ", interval: "1m" },
        { symbol: "SPY", interval: "5m" },
        { symbol: "QQQ", interval: "1m" },
      ]),
    ).toBe(key);
  });

  test("differs when a ticker or an interval does", () => {
    const key = subscriptionsKey([{ symbol: "SPY", interval: "5m" }]);
    expect(subscriptionsKey([{ symbol: "SPY", interval: "1m" }])).not.toBe(key);
    expect(subscriptionsKey([{ symbol: "QQQ", interval: "5m" }])).not.toBe(key);
    expect(subscriptionsKey([])).not.toBe(key);
  });
});

describe("entryWatchMessage", () => {
  test("watches an instrument, or stops", () => {
    expect(JSON.parse(entryWatchMessage({ symbol: "SPY", con_id: 9 }))).toEqual(
      {
        type: "watch_entry_quote",
        symbol: "SPY",
        con_id: 9,
      },
    );
    expect(JSON.parse(entryWatchMessage(null))).toEqual({
      type: "unwatch_entry_quote",
    });
  });
});

describe("chainWatchMessage", () => {
  test("watches a chain's contracts, or stops", () => {
    expect(JSON.parse(chainWatchMessage({ symbol: "SPY", con_ids: [7, 8] }))).toEqual({
      type: "watch_chain_quotes",
      symbol: "SPY",
      con_ids: [7, 8],
    });
    expect(JSON.parse(chainWatchMessage(null))).toEqual({
      type: "unwatch_chain_quotes",
    });
  });
});

describe("internalsWatchMessage", () => {
  test("asks for the internals of SPY or QQQ, or to stop", () => {
    expect(JSON.parse(internalsWatchMessage({ symbol: "SPY", ids: ["tick"] }))).toEqual({
      type: "watch_internals",
      symbol: "SPY",
      ids: ["tick"],
    });
    expect(JSON.parse(internalsWatchMessage(null))).toEqual({ type: "unwatch_internals" });
  });
});
