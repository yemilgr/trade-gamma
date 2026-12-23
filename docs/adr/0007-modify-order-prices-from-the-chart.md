# 7. Order prices can be changed by dragging them on a contract chart

Date: 2026-11-09 · Status: accepted, amended by 0028 and 0034 · Amends 0006 and spec 25 in "modifying orders by hand is out of scope"

## Context

Spec 25 left modifying orders by hand out: the app could open, close and cancel, never change a live order. The user now wants the take profit and stop loss of an option position drawn on its contract chart and dragged with the mouse to adjust them.

## Decision

- A live order's **price** (a limit's price, a stop's trigger) can be changed from the backend path that already enforces the rules, by resending the same order with the new price. Quantity, side and type are never changed (quantity amended by 0019; amended by 0009: BE Trail replaces a stop with a `TRAIL`).
- Only orders this connection can modify are movable (its own, or all of them as the master client, `IB_CLIENT_ID=0`); the rest are drawn locked.
- The backend validates: price snapped to the option's tick, a take profit on the profit side and a stop loss on the loss side. The frontend checks the same to show it while dragging, but the backend decides.
- PAPER sends on release; LIVE asks for a confirmation first.

## Considered options

- **Cancel and re-open on every drag**: leaves the position unprotected between the two and loses a Bracket's link.
- **Keeping modification out and moving prices in TWS**: safest, but the chart already shows the lines and can't touch them.

## Consequences

- A drag can now move a stop on real money: the LIVE confirmation, the side rules and the backend validation are what stand between a slip and IB.
- Dragging real orders is checked by hand in PAPER; no test drives the mouse.
- Modifying quantity or type, or share orders on ticker charts, would each need a new decision.
