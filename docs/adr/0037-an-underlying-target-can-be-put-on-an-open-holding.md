# 37. An Underlying target can be put on an option already held

Date: 2026-12-29 · Status: accepted, implemented, pending PAPER · Spec 76 · Amends 0033 in "it replaces every order that protects the holding" and in its consequence that there is no exit in profit

## Context

ADR 0036 showed that one market sell with two price conditions joined by "or" works as an option's stop and target, but only an Open that waited for a drawn entry could have it. An option already held could get an Underlying stop (0033) and no exit in profit.

## Decision

- Alt+P on a ticker's chart puts the take profit of a bought option at a price of its underlying.
- Stop and target are **one order**. Whichever is placed second is added to it as a condition, by modifying the live order, so the holding is never without its stop.
- A target with no stop is an order with that one condition, marked `tk:underlying-target`: the app tells it by that, and doesn't count it as a stop (not moved by a trail, not drawn as `SL`).
- It replaces a take profit on the premium. With a stop or a trailing stop on the premium and none on the underlying it is **refused**.

## Considered options

- **Replacing the premium stop too**, as 0033 replaces everything: asking for a profit would leave the holding with no stop.
- **Cancelling and sending again with both conditions**: surer to be taken by IB, but there is a moment with no stop.
- **A second order**: IB holds it back for margin (0028).

## Consequences

- An option opened with the settings' legs needs Alt+S before Alt+P.
- A gap past the target fills at the open, at market, like the stop.
- **Not checked against IB**: adding a condition to a live order, and an order with only the target's condition.
