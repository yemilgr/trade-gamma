# 26. Orders of shares work in the pre-market and the post-market, as limits

Date: 2026-12-15 · Status: accepted, amended by 0034 · Spec 66 · Amends 0006 in "a Close is at market" and 0009, 0010, 0015 in "a stop is an `STP`"

## Context

No Open set `outsideRth`, so one sent before 09:30 ET waited for the open. The mark alone isn't enough: outside regular hours IB only works `LMT` and `STP LMT` orders of US stocks. A stop (`STP`) of the Bracket would protect nothing until 09:30, and a Close (`MKT`) would cancel the Bracket and then wait, leaving the holding open with no stop.

## Decision

- The backend tells the session (`pre`, `open`, `post`, `closed`) by SPY's hours as IB lists them, or by the fixed ones when IB doesn't answer in 3 s: an order never waits for them.
- In `pre` and `post`, for shares only:
  - An Open is always an `LMT` at the ask (the bid for a short), whatever `ORDER_TYPE` says. Every order of its Bracket has `outsideRth`, and its stop is an `STP LMT`.
  - A Close, whole or partial, is a DAY `LMT` past the quote. It is priced before the Bracket is cancelled: with no price nothing is touched.
  - A stop placed, or sent again, from the app is an `STP LMT`. A plain `STP` that would be moved is replaced by one.
- One setting, `ORDER_OUTSIDE_RTH_OFFSET_PERCENT` (0.5), is how far past the trigger, or past the quote, the limit goes.
- In `open` and `closed`, and for options, orders are as before.
- IB's warnings that an order is held (399 "will not be placed") or its mark ignored (2109) are shown.

## Considered options

- **Keeping the `STP` and warning that it sleeps until 09:30**: simpler, but the holding has no stop in the pre-market.
- **Refusing Opens outside regular hours**: safe, but trading then is what was asked for.
- **Turning the `STP LMT` back into an `STP` at 09:30**: an order changed with nobody asking, and only with the app running. Left out.

## Consequences

- An `STP LMT` may not fill if the price jumps past its limit, also after 09:30, where it stays one: the loss can be more than the Risk.
- A Close can rest. The holding has then no stop for what it closes: the page says so, a new Close replaces it (`orderRef` `tk:close`), and protective orders are refused beside it, since both could fill.
- A trailing stop has no form here that works outside regular hours: it still waits, and the preview and the notice say so.
- **Not checked against IB**: whether each leg needs the mark (all have it), the texts of 399 and 2109, and the fills (spec 66, ticket 01).
