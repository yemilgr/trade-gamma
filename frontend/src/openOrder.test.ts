import { describe, expect, test } from "vitest";
import {
  autoConfirms,
  canConfirm,
  describeBidAsk,
  describeContract,
  describeIv,
  describeCost,
  openTitle,
  openAction,
  describeLeg,
  requestOf,
  confirmedOf,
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
  withLiveOption,
  describeCap,
  describeRisk,
  describeMargin,
  describeOverRisk,
  describeMonth,
  describeSession,
  describeTarget,
  describeStopLoss,
  describeLossAtStop,
  describeMaxLoss,
  liveProblem,
  parseStop,
  quantityPlaceholder,
  riskQuantity,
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

describe("describeSession", () => {
  const at = (session: "pre" | "open" | "post" | "closed", over: Partial<OpenPreview> = {}) =>
    describeSession({ ...PREVIEW, session, outside_rth_offset: session === "open" ? null : 0.5, ...over });

  test("says how an Open goes outside regular hours", () => {
    expect(at("pre")).toBe(
      "Pre-market: sent as limits. The stop's limit is 0.5% past its trigger: a jump past it leaves it unfilled",
    );
    expect(at("post", { stop_loss: null })).toBe("Post-market: sent as a limit that works outside regular hours");
    expect(at("closed")).toBe("Market closed: the order waits for the next open");
  });

  test("says nothing in regular hours, nor of an option", () => {
    expect(at("open")).toBeNull();
    expect(describeSession(PREVIEW)).toBeNull();
  });
});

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
  expect(describeCost(PREVIEW)).toEqual({ quantity: "2", sum: " × $100.00 = $200.00" });
  expect(
    describeCost({ ...PREVIEW, quantity: 1500, entry: 12.5, cost: 18750 }),
  ).toEqual({ quantity: "1,500", sum: " × $12.50 = $18,750.00" });
});

test("describeCost of an option counts the 100 shares of each contract", () => {
  const option = {
    ...PREVIEW,
    entry: 1.42,
    quantity: 3,
    cost: 426,
    option: OPTION,
  };
  expect(describeCost(option)).toEqual({ quantity: "3", sum: " × $1.42 × 100 = $426.00" });
});

describe("autoConfirms", () => {
  const ready = {
    auto: true,
    fired: false,
    refusal: null,
    preview: PREVIEW,
    quantity: { type: "blank" } as const,
    stop: { type: "blank" } as const,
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
    stop: { type: "blank" } as const,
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

  test("never again once an order of it was sent, or may have been", () => {
    expect(canConfirm({ ...ready, sent: "the position is OPEN" })).toBe(false);
    expect(canConfirm({ ...ready, sent: null })).toBe(true);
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

  test("the bid, the ask and the spread, with its percent of the middle", () => {
    expect(describeBidAsk({ ...quote, bid: 12.2, ask: 12.22 })).toEqual({
      bid: "$12.20",
      ask: "$12.22",
      spread: "$0.02 (0.16%)",
    });
    expect(describeBidAsk({ ...quote, bid: 0.5012, ask: 0.5015 })).toEqual({
      bid: "$0.5012",
      ask: "$0.5015",
      spread: "$0.0003 (0.06%)",
    });
  });

  test("a side IB hasn't sent is null, with no spread", () => {
    const none = { bid: null, ask: null, spread: null };
    expect(describeBidAsk(null)).toEqual(none);
    expect(describeBidAsk({ ...quote, subscribed: false })).toEqual(none);
    expect(describeBidAsk({ ...quote, bid: null })).toEqual({ ...none, ask: "$763.60" });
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

// Spec 51: a long of 50 at 200 with the stop typed at 198, 500 shares by the Risk, cut by the Budget
const SIZED: OpenPreview = {
  ...PREVIEW,
  entry: 200,
  quantity: 50,
  cost: 10_000,
  stop_loss: 198,
  take_profit: 204,
  stop_loss_percent: null,
  take_profit_percent: null,
  stop_price: 198,
  take_profit_price: null,
  take_profit_multiple: 2,
  loss_at_stop: 100,
  risk: { dollars: 1000, percent: 1 },
  sized_by: "risk",
  cap: { by: "budget", dollars: 10_000 },
  caps: { budget: 10_000, buying_power: 50_000 },
};

describe("the Stop price field", () => {
  test("blank, a price over 0, or invalid", () => {
    expect(parseStop("  ")).toEqual({ type: "blank" });
    expect(parseStop(" 198.5 ")).toEqual({ type: "price", value: 198.5 });
    expect(parseStop("198.")).toEqual({ type: "price", value: 198 });
    expect(parseStop(".5")).toEqual({ type: "price", value: 0.5 });
    for (const bad of ["0", "0.00", "-5", "abc", "1,200", "1e3", ".", "1.2.3"])
      expect(parseStop(bad)).toEqual({ type: "invalid" });
  });

  test("goes in the request of shares, and not at all when blank", () => {
    expect(requestOf("long", "SPY", null, undefined, 198)).toEqual({
      symbol: "SPY",
      side: "long",
      quantity: null,
      stop_price: 198,
    });
    expect(requestOf("short", "SPY", 5)).not.toHaveProperty("stop_price");
    expect(requestOf("call", "SPY", 1, 9, 198)).not.toHaveProperty("stop_price");
  });

  test("an invalid one disables Confirm", () => {
    const ready = { preview: SIZED, quantity: { type: "blank" }, sending: false, mode: "paper" } as const;
    expect(canConfirm({ ...ready, stop: { type: "price", value: 198 } })).toBe(true);
    expect(canConfirm({ ...ready, stop: { type: "invalid" } })).toBe(false);
  });
});

describe("the Risk in the dialog", () => {
  test("the empty quantity says what sizes it", () => {
    expect(quantityPlaceholder(true)).toBe("auto (risk)");
    expect(quantityPlaceholder(false)).toBe("from Budget");
  });

  test("its line: dollars, percent and distance, N/A, Off, or none if it isn't told", () => {
    expect(describeRisk(SIZED)).toBe("$1,000.00 (1%) · $2.00/share");
    expect(describeRisk({ ...SIZED, stop_loss: null })).toBe("$1,000.00 (1%)");
    expect(describeRisk({ ...SIZED, risk: { dollars: null, percent: 0.5 } })).toBe("N/A (0.5%, no net liquidation)");
    expect(describeRisk({ ...SIZED, risk: null })).toBe("Off");
    expect(describeRisk(PREVIEW)).toBeNull();
  });

  test("the cap that cut it", () => {
    expect(describeCap(SIZED)).toBe("capped by Budget");
    expect(describeCap({ ...SIZED, cap: { by: "buying_power", dollars: 5000 } })).toBe("capped by buying power");
    expect(describeCap({ ...SIZED, cap: null })).toBeNull();
  });

  test("the target by its multiple, else by its percent", () => {
    expect(describeTarget(SIZED)).toBe("$204.00 · 2× stop distance");
    expect(describeTarget(PREVIEW)).toBe("$102.00 · +2%");
    expect(describeTarget({ ...PREVIEW, take_profit: null, take_profit_percent: null })).toBe("--");
  });
});

describe("riskQuantity", () => {
  const none = { budget: null, buying_power: null };

  test("the spec's table: the Risk over the distance, cut by the tighter cap", () => {
    const caps = { budget: 10_000, buying_power: null };
    expect(riskQuantity(1000, 200, 198, caps)).toEqual({ quantity: 50, cap: { by: "budget", dollars: 10_000 } });
    expect(riskQuantity(1000, 300, 285, caps)).toEqual({ quantity: 33, cap: { by: "budget", dollars: 10_000 } });
    expect(riskQuantity(1000, 20, 18, caps)).toEqual({ quantity: 500, cap: null });
    expect(riskQuantity(1000, 200, 198, { budget: 10_000, buying_power: 5000 })).toEqual({
      quantity: 25,
      cap: { by: "buying_power", dollars: 5000 },
    });
  });

  test("a short's too, and no share lost to the floats", () => {
    expect(riskQuantity(1000, 20, 22, none).quantity).toBe(500);
    expect(riskQuantity(0.3, 100.3, 100.2, none).quantity).toBe(3);
  });
});

describe("the live entry with a stop (spec 51)", () => {
  test("a typed stop stays: the quantity, the cost, the loss and the target follow", () => {
    const loose = { ...SIZED, caps: { budget: null, buying_power: null } };
    expect(withLivePrice(loose, 202)).toMatchObject({
      entry: 202,
      stop_loss: 198,
      quantity: 250,
      cost: 50_500,
      loss_at_stop: 1000,
      take_profit: 210,
      cap: null,
    });
  });

  test("the cap is worked out again at the live entry", () => {
    // 10,000 / 202
    expect(withLivePrice(SIZED, 202)).toMatchObject({ quantity: 49, loss_at_stop: 196, cap: { by: "budget" } });
  });

  test("the settings' stop moves with the entry, and the target with it", () => {
    const moving = { ...SIZED, stop_price: null, stop_loss_percent: 1 };
    expect(withLivePrice(moving, 300)).toMatchObject({ stop_loss: 297, take_profit: 306, quantity: 33 });
  });

  test("a typed or a Budget's quantity stays", () => {
    for (const sized_by of ["typed", "budget"] as const)
      expect(withLivePrice({ ...SIZED, sized_by, cap: null, caps: null }, 202)).toMatchObject({
        quantity: 50,
        loss_at_stop: 200,
      });
  });

  test("a stop the entry went past disables Confirm and says so, until it comes back", () => {
    const ready = { quantity: { type: "blank" }, stop: { type: "blank" }, sending: false, mode: "paper" } as const;
    const past = withLivePrice(SIZED, 197.5);
    expect(liveProblem(past)).toBe("Stop $198.00 must be below the entry $197.50 for a long");
    expect(canConfirm({ ...ready, preview: past })).toBe(false);
    expect(autoConfirms({ ...ready, preview: past, auto: true, fired: false, refusal: null })).toBe(false);
    expect(liveProblem(withLivePrice(SIZED, 198))).toContain("must be below");
    expect(canConfirm({ ...ready, preview: withLivePrice(SIZED, 199) })).toBe(true);
    const short = { ...SIZED, side: "short" as const, stop_price: 202, stop_loss: 202 };
    expect(liveProblem(withLivePrice(short, 203))).toBe("Stop $202.00 must be above the entry $203.00 for a short");
  });

  test("no share left, or a target under a tick, says so too", () => {
    const far = { ...SIZED, risk: { dollars: 10, percent: 1 }, caps: { budget: null, buying_power: null } };
    expect(liveProblem(withLivePrice(far, 210))).toBe("The Risk can't cover one share: its stop is $12.00 away");
    const poor = { ...SIZED, caps: { budget: 201, buying_power: null } };
    expect(liveProblem(withLivePrice(poor, 202))).toBe("Budget $201.00 can't afford one share at $202.00");
    const deep = { ...SIZED, side: "short" as const, stop_price: 202, stop_loss: 202, take_profit_multiple: 2 };
    expect(liveProblem(withLivePrice({ ...deep, sized_by: "typed" }, 100))).toContain("2× the stop distance");
  });

  test("an option has none of it", () => {
    const option = {
      ...PREVIEW,
      entry: 0.03,
      stop_loss: 0.03,
      option: { expiration: "2026-12-18", strike: 600, right: "C" as const, delta: 0.1, con_id: 9 },
    };
    expect(liveProblem(option)).toBeNull();
    expect(describeRisk(option)).toBeNull();
    expect(withLivePrice(option, 0.05)).not.toHaveProperty("loss_at_stop");
  });
});

describe("a typed take profit (spec 67)", () => {
  const TYPED: OpenPreview = {
    ...SIZED,
    take_profit: 210,
    take_profit_price: 210,
    take_profit_multiple: null,
    take_profit_percent: null,
  };
  const ready = { quantity: { type: "blank" }, stop: { type: "blank" }, sending: false, mode: "paper" } as const;

  test("stays where it is when the live entry moves", () => {
    expect(withLivePrice(TYPED, 202)).toMatchObject({ entry: 202, take_profit: 210 });
    expect(liveProblem(withLivePrice(TYPED, 202))).toBeNull();
  });

  test("says why when the entry passes it, with or without a stop", () => {
    const long = "Take profit $210.00 must be above the entry $210.00 for a long";
    expect(liveProblem(withLivePrice({ ...TYPED, sized_by: "typed" }, 210))).toBe(long);
    const bare = { ...TYPED, sized_by: "typed" as const, stop_price: null, stop_loss: null };
    expect(liveProblem(withLivePrice(bare, 210))).toBe(long);
    const short = { ...bare, side: "short" as const, take_profit: 190, take_profit_price: 190 };
    expect(liveProblem(withLivePrice(short, 189))).toBe(
      "Take profit $190.00 must be below the entry $189.00 for a short",
    );
    expect(canConfirm({ ...ready, preview: withLivePrice(short, 189) })).toBe(false);
  });
});

describe("an option's Underlying stop (spec 69)", () => {
  // TSLA at 398 and a call at $1.00 with a delta of 0.40
  const CALL: OpenPreview = {
    ...PREVIEW,
    symbol: "TSLA",
    entry: 1,
    quantity: 5,
    cost: 500,
    stop_loss: null,
    stop_loss_percent: null,
    take_profit: null,
    take_profit_percent: null,
    option: { expiration: "2026-12-18", strike: 400, right: "C", delta: 0.4, con_id: 9 },
    underlying_stop: 396,
    spot: 398,
    loss_per_contract: 80,
    loss_at_stop: 400,
    risk: null,
    sized_by: "typed",
    cap: null,
    caps: null,
  };
  // With neither stop
  const PLAIN = { ...CALL, underlying_stop: null, spot: null, loss_per_contract: 100, loss_at_stop: null };
  // With the settings' at 20 % of the premium
  const PREMIUM = { ...PLAIN, stop_loss: 0.8, stop_loss_percent: 20, loss_per_contract: 20, loss_at_stop: 100 };
  const PUT: OpenPreview = {
    ...CALL,
    option: { ...CALL.option!, right: "P", strike: 396, delta: -0.4 },
    underlying_stop: 400,
  };
  const ready = { quantity: { type: "blank" }, stop: { type: "blank" }, sending: false, mode: "paper" } as const;

  test("is asked for with the option, and left out when blank", () => {
    expect(requestOf("put", "TSLA", 5, 9, 400)).toEqual({
      symbol: "TSLA",
      side: "long",
      quantity: 5,
      option: "put",
      con_id: 9,
      underlying_stop: 400,
    });
    expect(requestOf("call", "TSLA", 5, 9)).not.toHaveProperty("underlying_stop");
  });

  test("the lines: the stop and how far the underlying is, the estimate there and the whole premium", () => {
    expect(describeStopLoss(CALL)).toBe("TSLA ≤ $396.00 · $2.00 away");
    expect(describeStopLoss(PUT)).toBe("TSLA ≥ $400.00 · $2.00 away");
    expect(describeLossAtStop(CALL)).toBe("≈ $400.00");
    expect(describeMaxLoss(CALL)).toBe("$500.00");
  });

  test("the take profit's line says it isn't sent beside one", () => {
    expect(describeTarget(CALL)).toBe("not sent with an Underlying stop");
    expect(describeTarget({ ...PLAIN, take_profit: 1.4, take_profit_percent: 40 })).toBe("$1.40 · +40%");
    expect(describeTarget(PLAIN)).toBe("--");
  });

  test("with none, the stop is the premium's", () => {
    expect(describeStopLoss(PREMIUM)).toBe("$0.80 · −20%");
    expect(describeLossAtStop(PLAIN)).toBeNull();
    expect(describeMaxLoss(PLAIN)).toBe("$500.00");
    // The loss at a stop of the premium, or of shares, is no estimate
    expect(describeLossAtStop(PREMIUM)).toBe("$100.00");
    expect(describeLossAtStop({ ...PREVIEW, loss_at_stop: 100 })).toBe("$100.00");
    expect(describeMaxLoss(PREVIEW)).toBeNull();
    expect(describeStopLoss(null)).toBe("--");
  });

  test("the loss follows the underlying, the delta and the premium", () => {
    expect(withLiveOption(CALL, 399, null)).toMatchObject({ spot: 399, loss_per_contract: 100, loss_at_stop: 500 });
    expect(withLiveOption(CALL, 396.3, null)).toMatchObject({ loss_per_contract: 12, loss_at_stop: 60 });
    expect(withLiveOption(PUT, 399, -0.5)).toMatchObject({ loss_per_contract: 50, loss_at_stop: 250 });
    // Half a cent goes up, as in the backend
    expect(withLiveOption(CALL, 396.5, 0.2507)).toMatchObject({ loss_per_contract: 12.54 });
    // Never over the premium, which is live too
    expect(withLiveOption(withLivePrice(CALL, 0.5), null, null)).toMatchObject({
      cost: 250,
      loss_per_contract: 50,
      loss_at_stop: 250,
    });
  });

  test("the delta heard is the contract's, with or without a stop", () => {
    expect(withLiveOption(CALL, null, 0.45).option?.delta).toBe(0.45);
    expect(withLiveOption(PLAIN, 399, 0.45)).toEqual({ ...PLAIN, option: { ...PLAIN.option, delta: 0.45 } });
  });

  test("shares are left alone", () => {
    expect(withLiveOption(PREVIEW, 399, 0.45)).toBe(PREVIEW);
  });

  test("the underlying at or past the stop disables Confirm and says so, until it comes back", () => {
    const past = withLiveOption(CALL, 396, null);
    expect(liveProblem(past)).toBe("TSLA: underlying stop $396.00 must be below $396.00 for a call");
    expect(canConfirm({ ...ready, preview: past })).toBe(false);
    expect(canConfirm({ ...ready, preview: withLiveOption(CALL, 396.01, null) })).toBe(true);
    expect(liveProblem(withLiveOption(PUT, 400.5, null))).toBe(
      "TSLA: underlying stop $400.00 must be above $400.50 for a put",
    );
  });

  describe("sized by the Risk", () => {
    // $400 of Risk and a Budget of $1,000
    const risk = { dollars: 400, percent: 1 };
    const caps = { budget: 1000, buying_power: null };
    const SIZED_CALL: OpenPreview = { ...CALL, risk, sized_by: "risk", caps };

    test("its line has what a contract loses", () => {
      expect(describeRisk(SIZED_CALL)).toBe("$400.00 (1%) · $80.00/contract");
      expect(describeRisk({ ...SIZED_CALL, risk: null })).toBe("Off");
      expect(describeRisk({ ...SIZED_CALL, risk: { dollars: null, percent: 1 } })).toBe("N/A (1%, no net liquidation)");
    });

    test("the quantity, the cost and the losses follow the underlying and the delta", () => {
      // The spec's table
      expect(withLiveOption({ ...SIZED_CALL, underlying_stop: 394 }, null, null)).toMatchObject({
        quantity: 4, cost: 400, loss_per_contract: 100, loss_at_stop: 400, cap: null,
      });
      expect(withLiveOption({ ...SIZED_CALL, underlying_stop: 397.7 }, null, null)).toMatchObject({
        quantity: 10, cost: 1000, loss_per_contract: 12, loss_at_stop: 120, cap: { by: "budget", dollars: 1000 },
      });
      expect(withLiveOption(SIZED_CALL, 397, null)).toMatchObject({ quantity: 10, loss_at_stop: 400 });
      expect(withLiveOption(SIZED_CALL, null, 0.5)).toMatchObject({ quantity: 4, loss_at_stop: 400 });
    });

    test("and the premium, with its stop or without any", () => {
      const premium: OpenPreview = { ...PREMIUM, risk, sized_by: "risk", caps };
      expect(withLiveOption(withLivePrice(premium, 1), null, null)).toMatchObject({ quantity: 10, loss_per_contract: 20 });
      // $2.00, its stop at $1.60: ten by the Risk, five by the Budget
      expect(withLiveOption(withLivePrice(premium, 2), null, null)).toMatchObject({
        quantity: 5, cost: 1000, stop_loss: 1.6, loss_per_contract: 40, loss_at_stop: 200, cap: { by: "budget", dollars: 1000 },
      });
      const plain: OpenPreview = { ...PLAIN, risk, sized_by: "risk", caps };
      expect(withLiveOption(withLivePrice(plain, 2), null, null)).toMatchObject({
        quantity: 2, cost: 400, loss_per_contract: 200, loss_at_stop: null,
      });
    });

    test("a typed or a Budget's quantity stays", () => {
      for (const sized_by of ["typed", "budget"] as const)
        expect(withLiveOption({ ...SIZED_CALL, sized_by, caps: null }, 397, null)).toMatchObject({
          quantity: 5,
          loss_at_stop: 200,
        });
    });

    test("when it no longer gives a contract, Confirm is disabled with why", () => {
      const poor = { ...SIZED_CALL, risk: { dollars: 80, percent: 1 } };
      expect(liveProblem(withLiveOption(poor, null, null))).toBeNull();
      expect(liveProblem(withLiveOption(poor, 399, null))).toBe(
        "The Risk can't cover one contract: it loses $100.00 at its stop",
      );
      const dear = { ...SIZED_CALL, caps: { budget: 150, buying_power: null } };
      expect(liveProblem(withLiveOption(withLivePrice(dear, 2), null, null))).toBe(
        "Budget $150.00 can't afford one contract at $2.00",
      );
      const flat: OpenPreview = { ...PREMIUM, stop_loss_percent: 0.1, risk, sized_by: "risk", caps };
      expect(liveProblem(withLiveOption(withLivePrice(flat, 0.5), null, null))).toBe(
        "A contract loses nothing at its stop: type a quantity to size the order",
      );
      // Past the stop there is nothing to size by: that is what it says
      expect(liveProblem(withLiveOption(SIZED_CALL, 395, null))).toContain("must be below $395.00");
    });
  });
});

describe('an Open of an index future (spec 72)', () => {
  const future: OpenPreview = {
    symbol: 'MNQ1!', side: 'long', mode: 'paper', order_type: 'LMT', entry: 25000, quantity: 2, cost: 100000,
    notional: 100000, stop_loss: 24960, take_profit: 25080, stop_loss_percent: null, take_profit_percent: null,
    tick: 0.25, stop_price: 24960, take_profit_price: null, take_profit_multiple: 2, loss_per_contract: 80,
    loss_at_stop: 160, risk: null, sized_by: 'typed', cap: null, caps: null,
    future: { root: 'MNQ', contract_month: '202703', multiplier: 2 },
  }

  test('the title names its month', () => {
    expect(describeMonth(future)).toBe('Mar27')
    expect(describeMonth(null)).toBeNull()
  })

  test('its legs read in points, not percent', () => {
    expect(describeStopLoss(future)).toBe('$24,960.00 · −40.00 pts')
    expect(describeTarget(future)).toBe('$25,080.00 · +80.00 pts')
    expect(describeStopLoss({ ...future, side: 'short', stop_loss: 25040 })).toBe('$25,040.00 · −40.00 pts')
  })

  test('the Risk line has points and dollars per contract', () => {
    expect(describeRisk(future)).toBe('Off · 40.00 pts = $80.00/contract')
    expect(describeRisk({ ...future, risk: { dollars: 500, percent: 1 } })).toBe(
      '$500.00 (1%) · 40.00 pts = $80.00/contract',
    )
  })

  test('the notional counts the multiplier', () => {
    expect(describeCost(future)).toEqual({ quantity: '2', sum: ' × $25,000.00 × 2 = $100,000.00' })
  })

  test('a live price works the legs, the notional and the loss out again on its tick and multiplier', () => {
    // A typed stop stays put: 50 points at 2 dollars for 2 contracts
    const live = withLivePrice(future, 25010)
    expect(live).toMatchObject({
      entry: 25010, stop_loss: 24960, take_profit: 25110, loss_per_contract: 100, loss_at_stop: 200,
      notional: 100040, cost: 100040,
    })
    const percent = { ...future, stop_price: null, stop_loss_percent: 0.15, take_profit_multiple: null, take_profit_percent: 0.3 }
    expect(withLivePrice(percent, 25010)).toMatchObject({ stop_loss: 24972.5, take_profit: 25085 })
  })
})

describe('sizing an Open of a future (spec 72, ticket 04)', () => {
  const sized: OpenPreview = {
    symbol: 'MNQ1!', side: 'long', mode: 'paper', order_type: 'LMT', entry: 25000, quantity: 1, cost: 50000,
    notional: 50000, stop_loss: 24960, take_profit: null, stop_loss_percent: null, take_profit_percent: null,
    tick: 0.25, stop_price: 24960, take_profit_price: null, take_profit_multiple: null, loss_per_contract: 80,
    loss_at_stop: 80, risk: { dollars: 500, percent: 1 }, sized_by: 'risk',
    cap: { by: 'budget', dollars: 10000 }, caps: { budget: 10000, available_funds: 50000 },
    future: { root: 'MNQ', contract_month: '202703', multiplier: 2 },
    margin: 9600, margin_per_contract: 9600, commission: 1.22, commission_per_contract: 1.22,
  }

  test('the margin, and N/A without one', () => {
    expect(describeMargin(sized)).toBe('$9,600.00')
    expect(describeMargin({ ...sized, margin: null })).toBe('N/A')
    expect(describeMargin({ ...sized, future: undefined })).toBeNull()
  })

  test('the loss at the stop with about what opening and closing costs', () => {
    expect(describeLossAtStop(sized)).toBe('$80.00 + about $1.22 in commissions')
    expect(describeLossAtStop({ ...sized, commission: null })).toBe('$80.00')
  })

  test('a typed quantity that loses more than the Risk is told, not blocked', () => {
    const ten: OpenPreview = { ...sized, sized_by: 'typed', quantity: 100, loss_at_stop: 8000, cap: null, caps: null }
    expect(describeOverRisk(ten)).toBe('$8,000.00: 16× your Risk')
    expect(describeOverRisk(sized)).toBeNull()
    expect(describeOverRisk({ ...ten, risk: null })).toBeNull()
    expect(liveProblem(ten)).toBeNull()
  })

  test('the cap by the available funds is named', () => {
    expect(describeCap({ ...sized, cap: { by: 'available_funds', dollars: 2000 } })).toBe('capped by available funds')
  })

  test('a live stop percent sizes it again by both caps, its margin and its commissions', () => {
    const moving: OpenPreview = { ...sized, stop_price: null, stop_loss_percent: 0.04, caps: { budget: 100000, available_funds: 20000 }, cap: null }
    // 0.04% of 25,000 is 10 points, 20 dollars: 25 contracts, and the funds pay for 2
    expect(withLivePrice(moving, 25000.25)).toMatchObject({
      quantity: 2, cap: { by: 'available_funds', dollars: 20000 }, margin: 19200, commission: 2.44,
      loss_at_stop: 40,
    })
  })

  test('with no Risk the Budget sizes it, which is no cap', () => {
    const budget: OpenPreview = { ...sized, risk: null, sized_by: 'budget', caps: { budget: 30000, available_funds: 50000 }, cap: null }
    expect(withLivePrice(budget, 25000.25)).toMatchObject({ quantity: 3, cap: null })
  })

  test('a live price that leaves no contract says why', () => {
    const wide: OpenPreview = { ...sized, stop_price: 24700, caps: { budget: 10000, available_funds: 50000 } }
    // 300.25 points are 600.50 dollars, more than the Risk
    expect(liveProblem(withLivePrice(wide, 25000.25))).toBe('The Risk can’t cover one contract: it loses $600.50 at its stop')
    const poor: OpenPreview = { ...sized, caps: { budget: 9000, available_funds: 50000 } }
    expect(liveProblem(withLivePrice(poor, 25000.25))).toBe('Budget $9,000.00 can’t afford one contract: its margin is $9,600.00')
  })
})

test("what is confirmed names the month a future's preview shows", () => {
  const request = requestOf("long", "MNQ1!", 2);
  const future = { future: { root: "MNQ", contract_month: "202703", multiplier: 2 } } as OpenPreview;
  expect(confirmedOf(request, future)).toEqual({ ...request, contract_month: "202703" });
  // Shares and options have none
  expect(confirmedOf(request, {} as OpenPreview)).toEqual(request);
});

describe('what the dialog says of a waiting Open of options (spec 75)', () => {
  const waiting = {
    symbol: 'TSLA',
    underlying_stop: 395.5,
    underlying_target: 402,
    entry_price: 396,
    spot: 398,
    option: { right: 'C' },
  } as OpenPreview

  test('its stop is measured from the drawn entry, not the price now', () => {
    expect(describeStopLoss(waiting)).toBe('TSLA ≤ $395.50 · $0.50 away')
  })

  test('its target goes in the stop’s order, over a call’s and under a put’s', () => {
    expect(describeTarget(waiting)).toBe('TSLA ≥ $402.00 · in the stop’s order')
    expect(describeTarget({ ...waiting, option: { right: 'P' } } as OpenPreview)).toBe('TSLA ≤ $402.00 · in the stop’s order')
  })
})
