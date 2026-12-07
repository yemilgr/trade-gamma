# 20. A stop and a take profit are born as a pair, with the same quantity

Date: 2026-12-07 · Status: accepted · Amends 0010 in "for the whole holding" and 0017 in "the second order joins the group"

## Context

With a stop resting for 3 of 5 puts, a take profit for the 5 joined the stop's OCA group and IB refused it (201, not enough margin: it counted a short sale). The user wants the existing order cancelled and both created together, as a Bracket attached to the entry, with the existing order's quantity.

## Decision

- IB has no documented way to attach children (`parentId`) to a parent that has filled, so the pair is two orders in a **new** OCA group, `ocaType` 1.
- Adding an order of the other kind (a take profit beside a stop or trail, or the reverse) **always** cancels the existing one and sends it again beside the new one, also when it was already in a group of ours.
- The new order is for what is left to fill of the existing ones, never more than the holding; the notice and the confirmation say what is not covered. With nothing to pair with, the whole holding.
- Moving an order is unchanged. The Bracket dialog's two new legs are still for the whole holding.

## Consequences

- Every pairing has the window of 0017 without the resent order.
- **Not checked against IB**: whether it accepts the second order of a pair on a long option, with a quantity equal to the first or below the holding. If it refuses the take profit, the stop stays (0017).
