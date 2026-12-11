import { describe, expect, test } from "vitest";
import {
  autoConfirms,
  canConfirm,
  describeContract,
  describeIv,
  describeCost,
  openTitle,
  openAction,
  describeLeg,
  requestOf,
  opensFromKey,
  parseQuantity,
  initialPick,
  movePick,
  sortedRows,
  formatVolume,
  strikesTopDown,
  withLiveQuotes,
  chainConIds,
  chainDelta,
  spotSlot,
  chainKey,
  pickedContract,
  formatQuote,
  expirationLabel,
  type Chain,
  type ChainQuote,
  type ChainContract,
  type OpenPreview,
  type EntryQuote,
  livePrice,
  quoteIsOf,
  watchTarget,
  legPrice,
  withLivePrice,
} from "./openOrder.ts";

const PREVIEW: OpenPreview = {
  symbol: "SPY",
  side: "long",
  mode: "paper",
  order_type: "LMT",
  entry: 100,
  quantity: 2,
  cost: 200,
  stop_loss: 99,
  take_profit: 102,
  stop_loss_percent: 1,
  take_profit_percent: 2,
  tick: 0.01,
};

describe("opensFromKey", () => {
  const free = { inTextField: false, hasSelection: false, dialogOpen: false };

  test("opens with the focus out of a text field, no selection and no dialog", () => {
    expect(opensFromKey(free)).toBe(true);
  });

  test("not in a text field, over a selection or with a dialog open", () => {
    expect(opensFromKey({ ...free, inTextField: true })).toBe(false);
    expect(opensFromKey({ ...free, hasSelection: true })).toBe(false);
    expect(opensFromKey({ ...free, dialogOpen: true })).toBe(false);
  });
});

describe("parseQuantity", () => {
  test("blank is the Budget's", () => {
    expect(parseQuantity("")).toEqual({ type: "blank" });
    expect(parseQuantity("  ")).toEqual({ type: "blank" });
  });

  test("whole positive numbers", () => {
    expect(parseQuantity("15")).toEqual({ type: "quantity", value: 15 });
    expect(parseQuantity(" 007 ")).toEqual({ type: "quantity", value: 7 });
  });

  test("anything else is invalid", () => {
    for (const text of ["0", "-2", "1.5", "1e3", "abc", "10 shares"]) {
      expect(parseQuantity(text)).toEqual({ type: "invalid" });
    }
  });
});

test("openTitle names the side and the ticker", () => {
  expect(openTitle("long", "SPY")).toBe("Open LONG SPY");
  expect(openTitle("short", "QQQ")).toBe("Open SHORT QQQ");
  expect(openTitle("call", "SPX")).toBe("Buy CALL SPX");
  expect(openTitle("put", "SPY")).toBe("Buy PUT SPY");
});

test("requestOf asks shares by side and an option, always long, by its right", () => {
  expect(requestOf("short", "SPY", 3)).toEqual({
    symbol: "SPY",
    side: "short",
    quantity: 3,
  });
  expect(requestOf("call", "SPY", null)).toEqual({
    symbol: "SPY",
    side: "long",
    quantity: null,
    option: "call",
  });
  expect(requestOf("put", "SPY", 2, 99)).toMatchObject({
    option: "put",
    con_id: 99,
  });
});

const OPTION = {
  expiration: "2026-10-22",
  strike: 101,
  right: "C" as const,
  delta: 0.4,
  con_id: 5,
};

test("describeContract reads the chosen contract", () => {
  expect(describeContract(OPTION)).toBe("Oct 22 · 101 C · Δ 0.40");
  expect(
    describeContract({ ...OPTION, strike: 5000.5, right: "P", delta: -0.3 }),
  ).toBe("Oct 22 · 5,000.5 P · Δ -0.30");
});

test("describeCost reads the preview in en-US dollars", () => {
  expect(describeCost(PREVIEW)).toBe("2 × $100.00 = $200.00");
  expect(
    describeCost({ ...PREVIEW, quantity: 1500, entry: 12.5, cost: 18750 }),
  ).toBe("1,500 × $12.50 = $18,750.00");
});

test("describeCost of an option counts the 100 shares of each contract", () => {
  const option = {
    ...PREVIEW,
    entry: 1.42,
    quantity: 3,
    cost: 426,
    option: OPTION,
  };
  expect(describeCost(option)).toBe("3 × $1.42 × 100 = $426.00");
});

describe("autoConfirms", () => {
  const ready = {
    auto: true,
    fired: false,
    refusal: null,
    preview: PREVIEW,
    quantity: { type: "blank" } as const,
    sending: false,
    mode: "paper",
  } as const;

  test("sends once the preview is valid", () => {
    expect(autoConfirms(ready)).toBe(true);
  });

  test("not when manual, already sent, refused, without a preview, sending or without a mode", () => {
    expect(autoConfirms({ ...ready, auto: false })).toBe(false);
    expect(autoConfirms({ ...ready, fired: true })).toBe(false);
    expect(autoConfirms({ ...ready, refusal: "Daily Loss Limit reached" })).toBe(false);
    expect(autoConfirms({ ...ready, preview: null })).toBe(false);
    expect(autoConfirms({ ...ready, sending: true })).toBe(false);
    expect(autoConfirms({ ...ready, mode: null })).toBe(false);
  });
});

describe("canConfirm", () => {
  const ready = {
    preview: PREVIEW,
    quantity: { type: "blank" } as const,
    sending: false,
    mode: "paper",
  } as const;

  test("needs a preview of what is typed, and nothing in flight", () => {
    expect(canConfirm(ready)).toBe(true);
    expect(
      canConfirm({ ...ready, quantity: { type: "quantity", value: 2 } }),
    ).toBe(true);
  });

  test("not without a preview, with an invalid quantity or while sending", () => {
    expect(canConfirm({ ...ready, preview: null })).toBe(false);
    expect(canConfirm({ ...ready, quantity: { type: "invalid" } })).toBe(false);
    expect(canConfirm({ ...ready, sending: true })).toBe(false);
  });

  test("not while the account mode (PAPER / LIVE) is unknown", () => {
    expect(canConfirm({ ...ready, mode: null })).toBe(false);
    expect(canConfirm({ ...ready, mode: "live" })).toBe(true);
  });
});

const row = (
  con_id: number,
  strike: number,
  reject: string | null = null,
): ChainContract => ({
  con_id,
  strike,
  bid: 1,
  ask: 1.1,
  spread: 0.1,
  delta: 0.4,
  volume: 1000,
  score: 72,
  reject,
});

const CHAIN: Chain = {
  selection: "manual",
  spot: 100,
  auto_con_id: 12,
  expirations: [
    {
      expiration: "2026-10-22",
      contracts: [row(11, 99), row(12, 100), row(13, 101, "volume 3 < 500")],
    },
    { expiration: "2026-10-23", contracts: [row(21, 99), row(22, 100)] },
  ],
};

describe("the chain the manual selection shows", () => {
  test("starts on the expiration and the row of the contract auto would buy", () => {
    expect(initialPick(CHAIN)).toEqual({ expiration: 0, conId: 12 });
    expect(initialPick({ ...CHAIN, auto_con_id: 22 })).toEqual({
      expiration: 1,
      conId: 22,
    });
  });

  test("with no auto pick it starts on the strike nearest the spot of the first expiration", () => {
    expect(initialPick({ ...CHAIN, auto_con_id: null })).toEqual({
      expiration: 0,
      conId: 12,
    });
  });

  test("the rows list the highest strike on top", () => {
    expect(strikesTopDown(CHAIN.expirations[0].contracts).map((c) => c.con_id)).toEqual([13, 12, 11]);
  });

  test("arrows move the row (down: the next lower strike) within the expiration without wrapping", () => {
    expect(
      movePick(CHAIN, { expiration: 0, conId: 11 }, { type: "row", step: -1 })
        .conId,
    ).toBe(12);
    // the 101 row fails a filter: it isn't listed, so 12 is the top
    expect(
      movePick(CHAIN, { expiration: 0, conId: 12 }, { type: "row", step: -1 })
        .conId,
    ).toBe(12);
    expect(
      movePick(CHAIN, { expiration: 0, conId: 12 }, { type: "row", step: 1 })
        .conId,
    ).toBe(11);
    expect(
      movePick(CHAIN, { expiration: 0, conId: 11 }, { type: "row", step: 1 })
        .conId,
    ).toBe(11);
  });

  test("changing the expiration keeps the strike, or the nearest one", () => {
    expect(
      movePick(
        CHAIN,
        { expiration: 0, conId: 12 },
        { type: "expiration", step: 1 },
      ),
    ).toEqual({
      expiration: 1,
      conId: 22,
    });
    expect(
      movePick(
        CHAIN,
        { expiration: 0, conId: 13 },
        { type: "expiration", step: 1 },
      ),
    ).toEqual({
      expiration: 1,
      conId: 22,
    });
    expect(
      movePick(
        CHAIN,
        { expiration: 1, conId: 22 },
        { type: "expiration", step: 1 },
      ).expiration,
    ).toBe(1);
  });

  test("keys: up and down rows, page up and down expirations", () => {
    expect(chainKey("ArrowDown")).toEqual({ type: "row", step: 1 });
    expect(chainKey("ArrowUp")).toEqual({ type: "row", step: -1 });
    expect(chainKey("PageDown")).toEqual({ type: "expiration", step: 1 });
    expect(chainKey("PageUp")).toEqual({ type: "expiration", step: -1 });
    expect(chainKey("a")).toBeNull();
  });

  test("the contract picked is found by its con_id, with the reason it fails a filter", () => {
    expect(pickedContract(CHAIN, { expiration: 0, conId: 13 })?.reject).toBe(
      "volume 3 < 500",
    );
    expect(pickedContract(CHAIN, { expiration: 0, conId: 99 })).toBeNull();
  });

  test("a missing quote shows --, the expiration reads like Oct 22", () => {
    expect(formatQuote(0)).toBe("--");
    expect(formatQuote(1.5)).toBe("1.50");
    expect(expirationLabel("2026-10-22")).toBe("Oct 22");
  });

  test("a chosen contract goes in the request", () => {
    expect(requestOf("call", "SPY", null, 12)).toMatchObject({
      option: "call",
      con_id: 12,
    });
  });
});

describe("live price", () => {
  const quote: EntryQuote = {
    symbol: "SPY",
    con_id: null,
    bid: 763.4,
    ask: 763.6,
    last: 763.5,
    mid: 763.5,
    subscribed: true,
    stale: false,
  };
  const preview: OpenPreview = {
    symbol: "SPY",
    side: "long",
    mode: "paper",
    order_type: "MKT",
    entry: 763.0,
    quantity: 3,
    cost: 2289,
    stop_loss: null,
    take_profit: null,
    stop_loss_percent: null,
    take_profit_percent: null,
    tick: 0.01,
  };

  test("long takes the ask, short the bid, an option the mid", () => {
    expect(livePrice("long", quote)).toBe(763.6);
    expect(livePrice("short", quote)).toBe(763.4);
    expect(livePrice("call", quote)).toBe(763.5);
    expect(livePrice("put", { ...quote, mid: null })).toBeNull();
  });

  test("shares fall back to the last, and no subscription gives none", () => {
    expect(livePrice("long", { ...quote, ask: null })).toBe(763.5);
    expect(livePrice("long", { ...quote, subscribed: false })).toBeNull();
    expect(livePrice("long", null)).toBeNull();
  });

  test("the cost is worked out again, an option's with its 100 shares", () => {
    expect(withLivePrice(preview, 764)).toMatchObject({
      entry: 764,
      cost: 2292,
    });
    const option = {
      ...preview,
      option: {
        expiration: "2026-11-06",
        strike: 737,
        right: "P" as const,
        delta: -0.4,
        con_id: 9,
      },
    };
    expect(withLivePrice(option, 1.15)).toMatchObject({
      entry: 1.15,
      cost: 345,
    });
    expect(withLivePrice(preview, null)).toBe(preview);
  });

  test("the legs follow the live entry: a long's stop under, its target over", () => {
    expect(withLivePrice(PREVIEW, 200)).toMatchObject({ entry: 200, stop_loss: 198, take_profit: 204 });
  });

  test("a short's legs are the other way round", () => {
    const short = { ...PREVIEW, side: "short" as const };
    expect(withLivePrice(short, 200)).toMatchObject({ stop_loss: 202, take_profit: 196 });
  });

  test("an option's entry and legs are on its tick, an index's a nickel over $3", () => {
    const option = {
      ...PREVIEW,
      stop_loss_percent: 10,
      take_profit_percent: 20,
      option: { expiration: "2026-11-06", strike: 659, right: "P" as const, delta: -0.41, con_id: 9 },
    };
    expect(withLivePrice(option, 0.794)).toMatchObject({ entry: 0.79, stop_loss: 0.71, take_profit: 0.95 });
    expect(withLivePrice({ ...option, tick: 0.05 }, 3.87)).toMatchObject({
      entry: 3.85,
      stop_loss: 3.45,
      take_profit: 4.6,
    });
  });

  test("a leg with no percent stays none, and one under a tick is none", () => {
    expect(withLivePrice({ ...PREVIEW, stop_loss_percent: null, stop_loss: null }, 200).stop_loss).toBeNull();
    expect(legPrice("long", 0.01, 100, -1, 0.01)).toBeNull();
    expect(legPrice("long", 100, null, 1, 0.01)).toBeNull();
  });

  test("only the watched instrument's quote counts", () => {
    expect(quoteIsOf(quote, { symbol: "spy", con_id: null })).toBe(true);
    expect(quoteIsOf(quote, { symbol: "SPY", con_id: 9 })).toBe(false);
    expect(quoteIsOf(quote, null)).toBe(false);
  });

  test("an option is watched once its contract is known", () => {
    expect(watchTarget("call", "SPY", undefined)).toBeNull();
    expect(watchTarget("call", "SPY", 9)).toEqual({ symbol: "SPY", con_id: 9 });
    expect(watchTarget("long", "SPY", undefined)).toEqual({
      symbol: "SPY",
      con_id: null,
    });
  });
});

test("openAction gives the uppercase term and its tone", () => {
  expect(openAction("long")).toEqual({ verb: "Open", term: "LONG", tone: "long" });
  expect(openAction("short")).toEqual({ verb: "Open", term: "SHORT", tone: "short" });
  expect(openAction("call")).toEqual({ verb: "Buy", term: "CALL", tone: "long" });
  expect(openAction("put")).toEqual({ verb: "Buy", term: "PUT", tone: "short" });
});

test("describeLeg shows the price with the config's percent", () => {
  expect(describeLeg(0.34, 20, "stop")).toBe("$0.34 · −20%");
  expect(describeLeg(0.6, 40, "target")).toBe("$0.60 · +40%");
  expect(describeLeg(9.5, 12.5, "stop")).toBe("$9.50 · −12.5%");
  expect(describeLeg(null, 20, "stop")).toBe("--");
  expect(describeLeg(1, null, "target")).toBe("$1.00");
});

describe("the chain's live quotes", () => {
  const live = (con_id: number, quote: Partial<ChainQuote>): ChainQuote => ({
    con_id,
    bid: null,
    ask: null,
    spread: null,
    delta: null,
    volume: null,
    ...quote,
  });

  test("lay what is streamed over the contracts, keeping what isn't", () => {
    const rows = CHAIN.expirations[0].contracts;
    const merged = withLiveQuotes(rows, [
      live(12, { bid: 2, ask: 2.2, spread: 0.2, delta: 0.45, volume: 1500 }),
      live(13, { bid: 3 }),
    ]);
    expect(merged[0]).toBe(rows[0]);
    expect(merged[1]).toMatchObject({ bid: 2, ask: 2.2, spread: 0.2, delta: 0.45, volume: 1500, score: 72 });
    expect(merged[2]).toMatchObject({ bid: 3, ask: 1.1, delta: 0.4, volume: 1000 });
  });

  test("with none streamed the contracts are the chain's", () => {
    const rows = CHAIN.expirations[0].contracts;
    expect(withLiveQuotes(rows, null)).toBe(rows);
    expect(withLiveQuotes(rows, [])).toBe(rows);
  });

  test("the delta of a contract is the streamed one, else the chain's, none outside it", () => {
    expect(chainDelta(CHAIN, null, 12)).toBe(0.4);
    expect(chainDelta(CHAIN, [live(12, { delta: 0.47 })], 12)).toBe(0.47);
    expect(chainDelta(CHAIN, [live(12, { bid: 2 })], 12)).toBe(0.4);
    expect(chainDelta(CHAIN, null, 99)).toBeNull();
  });

  test("ask for every contract of every expiration", () => {
    expect(chainConIds(CHAIN)).toEqual([11, 12, 13, 21, 22]);
  });
});

describe("where the spot falls among the strikes", () => {
  const rows = strikesTopDown(CHAIN.expirations[0].contracts); // 101, 100, 99

  test("the line goes above the first strike under the spot", () => {
    expect(spotSlot(rows, 100.4)).toEqual({ before: 1, nearest: 1 });
    expect(spotSlot(rows, 99.6)).toEqual({ before: 2, nearest: 1 });
  });

  test("on a strike the line goes under it", () => {
    expect(spotSlot(rows, 100)).toEqual({ before: 2, nearest: 1 });
  });

  test("above every strike it is on top, under every strike at the bottom", () => {
    expect(spotSlot(rows, 120)).toEqual({ before: 0, nearest: 0 });
    expect(spotSlot(rows, 50)).toEqual({ before: 3, nearest: 2 });
  });

  test("with no rows there is nothing near", () => {
    expect(spotSlot([], 100)).toEqual({ before: 0, nearest: -1 });
  });
});

describe("what the IV filter says of the underlying (spec 36)", () => {
  test("shows the measures there are", () => {
    expect(describeIv("SPY", { iv_rank: 0.8213, iv_hv_ratio: 1.9, iv_reject: null, iv_notices: [] })).toEqual({
      measures: [
        { label: "IV rank", value: "82%" },
        { label: "IV / HV", value: "1.90" },
      ],
      warnings: [],
    });
  });

  test("warns of the rejection, naming the ticker", () => {
    expect(describeIv("spy", { iv_rank: 0.82, iv_reject: "IV rank 82% > 70%" }).warnings).toEqual([
      "SPY IV rank 82% > 70%: options are expensive",
    ]);
  });

  test("says which measure is unavailable, and leaves it out", () => {
    expect(
      describeIv("SPY", { iv_rank: null, iv_hv_ratio: 1.2, iv_reject: null, iv_notices: ["IV rank unavailable"] }),
    ).toEqual({ measures: [{ label: "IV / HV", value: "1.20" }], warnings: ["IV rank unavailable"] });
  });

  test("says nothing with no cap set, or nothing answered yet", () => {
    expect(describeIv("SPY", {})).toEqual({ measures: [], warnings: [] });
    expect(describeIv("SPY", null)).toEqual({ measures: [], warnings: [] });
  });
});

describe("the chain's volume and score", () => {
  test("a volume is shortened from a thousand", () => {
    expect(
      [0, 999, 1000, 1500, 12_340, 999_949, 999_950, 1_200_000].map(formatVolume),
    ).toEqual(["0", "999", "1K", "1.5K", "12.3K", "999.9K", "1M", "1.2M"]);
  });

  test("only the contracts passing the filters are listed, all if none does", () => {
    const ok = row(1, 100);
    const weak = row(2, 101, "volume 10 < 500");
    expect(sortedRows([ok, weak], "strike").map((x) => x.con_id)).toEqual([1]);
    expect(sortedRows([weak], "strike").map((x) => x.con_id)).toEqual([2]);
  });

  test("by score the best comes first, the unscored last", () => {
    const a = { ...row(1, 100), score: 40 };
    const b = { ...row(2, 101), score: 90 };
    const c = { ...row(3, 102), score: null };
    expect(sortedRows([a, c, b], "score").map((x) => x.con_id)).toEqual([2, 1, 3]);
    expect(sortedRows([a, c, b], "strike").map((x) => x.con_id)).toEqual([3, 2, 1]);
  });
});
