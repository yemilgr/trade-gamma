# 20. A stop and a take profit are born as a pair, with the same quantity

Date: 2026-12-07 · Status: accepted · Amends 0010 in "for the whole holding" and 0017 in "the second order joins the group"

## Context

With a stop resting for 3 of 5 puts, a take profit for the 5 joined the stop's OCA group and IB refused it (201, not enough margin: it counted a short sale). The user wants the existing order cancelled and both created together, as a Bracket attached to the entry, with the existing order's quantity.

## Decision

- IB has no documented way to attach children (`parentId`) to a parent that has filled, so the pair is two orders in a **new** OCA group, `ocaType` 1.
- Adding an order of the other kind (a take profit beside a stop or trail, or the reverse) **always** cancels the existing one and sends it again beside the new one, also when it was already in a group of ours.
- The new order is for what is left to fill of the existing ones, never more than the holding; the notice and the confirmation say what is not covered. With nothing to pair with, the whole holding.
- Moving an order is unchanged. The Bracket dialog's two new legs are still for the whole holding.

- **`ocaType` 2, not 1** (amended 2026-12-17). Seen in PAPER: with 1 IB cancelled the stop at the first of two contracts the take profit sold, so what was left had no stop until it filled too. With 2 IB takes off the other order what filled, and still works only one at a time. A group already alive keeps its type (0017).

## Consequences

- `ocaType` 2 checked in PAPER (2026-12-18): IB takes the pair with no margin warning, and as the take profit filled in two parts it took the stop from 2 to 1, then cancelled it.

- Every pairing has the window of 0017 without the resent order.
- IB accepts the second order of a pair, also below the holding (the user accepted spec 55 in PAPER, 2026-12-15, with no detail per check). If it refuses the take profit, the stop stays (0017).
