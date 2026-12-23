# 10. A holding's stop, take profit or trailing stop can be placed by clicking the chart

Date: 2026-11-10 · Status: accepted, amended by 0017, 0028, 0033 and 0034 · Amends 0009 in "refused while the holding already has a `TRAIL`" and in "the break-even is the only price a stop is created at"

## Context

ADR 0007 let a live order's price be dragged; ADR 0009 let the app create a stop, but only at the average price. The user now wants what IB's chart does: with a holding open, press a shortcut, see a bar follow the cursor, click, and get a stop, a take profit limit or a trailing stop at that price.

## Decision

- Three shortcuts (Alt+S Stop, Alt+P Take profit, Alt+Shift+S Trail) arm a one-shot **order bar** on the charts that draw order lines (the contract chart, and a ticker's latest session for shares). A click places the order for the whole holding; Escape cancels.
- They run through the backend path of `closing.py` and are never refused for risk (they only reduce it). They are refused only while orders of other applications that this client can't manage rest on the holding, while another action runs on it, when the confirmed holding changed, or when the price is on the wrong side of the **market** (a stop on the loss side, a take profit on the profit side), which the bar shows before the click.
- If the holding already has an order of that type, it is **moved** (as 0007 and 0009); otherwise a GTC `STP` / `LMT` is created. There are never two stops or two take profits on a holding.
- A stop and a trailing stop exclude each other: placing one replaces the other, in the order of 0009's BE Trail (regroup the take profit, cancel, wait for IB, send, restore on failure). A loose stop or trail and a loose take profit share an OCA group. (Amended by 0017: nothing is regrouped. Every order is born in its group, and a partner outside it is cancelled and sent again in it.)
- The trail starts at the clicked price and trails by `last − clicked price`, fixed in dollars.
- PAPER sends on the click; LIVE asks first (0007).

## Considered options

- **A configurable quantity**: partial stops and targets, but a dialog (or a second gesture) where the user asked for a click.
- **Refusing a stop while a trail rests, and the other way round**: simpler, but the app has no way to cancel a loose order (see below) and the user would have to go to TWS.
- **Checking the side against the average price, as 0007 does for dragging**: a stop above the average price (locking profit) would be fine, but one between the market and the average price would trigger at once, which the user can't want.
- **Order types in a dialog instead of one shortcut each**: more discoverable, but not IB's gesture.

## Consequences

- The app now creates stops, take profits and trails at prices chosen by hand, outside an Open. The Daily Loss Limit and the Budget don't apply to them.
- Moving a stop towards the loss side is allowed: it is an explicit action, and the wrong-side rule still bounds it.
- The relaxation of 0009 (a `TRAIL` no longer blocks BE Stop and BE Trail) applies to the chart's shortcuts only; the buttons keep refusing.
- The window without a stop while a stop is replaced by a trail (and the one with the stop and take profit in different OCA groups) are those of 0009.
- That IB revises a live order's group was wrong (10327, see 0017). Confirmed (the user accepted it in PAPER, 2026-12-15, with no detail per check): IB accepts a `TRAIL` on options, a loose `STP` and a loose `LMT` cancel each other through OCA, replacing a stop by a trail (and back) never leaves two live, and IB's default trigger method on options behaves as expected.
- Cancelling a loose protective order has no button yet (`DELETE /api/orders/{id}` cancels a whole Bracket); it is done from TWS until then.
- LIVE asks a second confirm click, as 0007.
