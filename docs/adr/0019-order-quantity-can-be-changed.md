# 19. A live order's quantity can be changed

Date: 2026-12-07 · Status: accepted · Amends 0007 in "quantity is never changed"

## Context

ADR 0007 let a live order's price be dragged and left quantity out. Changing how many shares or contracts an order is for meant going to TWS.

## Decision

- A click on the quantity of an order line's pill, or on the Qty cell of the orders list, opens one dialog. Its button is the only confirmation, in LIVE too.
- The number is what is **left to fill**; the order is resent with `totalQuantity = filled + that`, a whole number of at least 1 (to reach 0, cancel).
- The orders of a Bracket or OCA group **change together**: a stop and a take profit of different sizes would, once one fills, cancel the other and leave part of the holding unprotected.
- Exits and pending entries can both be changed. An exit never grows past the holding less what other exits cover, whichever application placed them. An entry grows only while the Daily Loss Limit allows opening (the Budget doesn't apply, as to a typed quantity), and an option is never sold to open in a larger quantity. Shrinking is never refused.
- A Bracket whose entry is partly filled is refused, as Close Half does. Nor does another exit of the holding grow meanwhile: that Bracket's legs already cover what has filled, and both could fill.
- `LMT`, `STP`, `TRAIL` and `MKT` orders, of this client (or any, as the master client). If one of the group can't be changed, nothing is sent.
- One order at a time, the stop side before the take profit, the entry before its legs when growing and after them when shrinking. If IB turns one down, those already changed are put back.

## Considered options

- **Changing only the order edited**: allows a partial take profit, but can leave part of the holding without a stop.
- **Cancel and send again**: leaves the holding unprotected in between and loses the Bracket's link.

## Consequences

- A stop can be left smaller than the holding; the dialog says how much.
- Confirmed (the user accepted spec 53 in PAPER, 2026-12-15, with no detail per check): IB accepts a new size for an order in an OCA group, for a `TRAIL` and for a Bracket's resting legs, and a stop and a take profit of one group can be resized one after the other.
