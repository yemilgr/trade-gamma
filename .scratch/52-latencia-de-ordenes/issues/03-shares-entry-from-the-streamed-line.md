# 03: Shares' entry from the streamed line

**What to build:** `Orders._entry` (the entry price of an Open of shares) reads the ask (long) or bid (short) of the Level 1 line the chart already streams when it ticked within `SPOT_FRESH_SECONDS`, as `_spot` already does for options, and asks IB for a snapshot only without one. Today every preview and every placement send `reqTickersAsync`, which can take seconds (about 11 s outside regular hours). Spec: [../spec.md](../spec.md), user stories 3, 4.

**Blocked by:** none

**Status:** done

- [x] `_entry` takes the side's price (ask for a long, bid for a short) of the open line when fresh; the last if the side has none, as today
- [x] A line that isn't fresh counts outside regular hours, as in `_streamed_price`; with no line, or no price on it, the snapshot decides, as today
- [x] Read only: the line is never requested here (`ib_async` keeps one `Ticker` per contract)
- [x] Preview and placement both benefit; the placement still plans again, so a stale preview never decides the price
- [x] The refusal `No price available for X; order not sent` is unchanged
- [x] pytest (`test_orders.py`): fresh line → no `reqTickersAsync`; stale during the session → snapshot; closed market with a line → line; no line → snapshot
- [x] Docs: `docs/ARCHITECTURE.md` (orders)
