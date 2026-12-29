# 37. An Underlying target can be put on an option already held

Date: 2026-12-29 · Status: accepted, implemented, pending PAPER · Spec 76 · Amends 0033 in "it replaces every order that protects the holding" and in its consequence that there is no exit in profit

## Context

ADR 0036 showed that one market sell with two price conditions joined by "or" works as an option's stop and target, but only an Open that waited for a drawn entry could have it. An option already held could get an Underlying stop (0033) and no exit in profit.

## Decision

- Alt+P on a ticker's chart puts the take profit of a bought option at a price of its underlying.
- Stop and target are **one order**. Whichever is placed second makes the app cancel that order and send one with both conditions, putting the old one back if IB turns the new one down.
- IB takes a new price in a live order but **not one condition more** (seen in PAPER, 2026-12-29): it took the new `orderRef`, left the conditions as they were and reported no error. A new order must come back with every condition it was sent with, and an order read from IB has the mark its conditions make it (`protective.true_mark`). Removing the target (0036) cancels and sends again too.
- A target with no stop is an order with that one condition, marked `tk:underlying-target`: the app tells it by that, and doesn't count it as a stop (not moved by a trail, not drawn as `SL`).
- It replaces a take profit on the premium. With a stop or a trailing stop on the premium and none on the underlying it is **refused**.

## Considered options

- **Replacing the premium stop too**, as 0033 replaces everything: asking for a profit would leave the holding with no stop.
- **Modifying the live order**: no moment without a stop, and what was built first; IB ignores the added condition.
- **A second order**: IB holds it back for margin (0028).

## Consequences

- An option opened with the settings' legs needs Alt+S before Alt+P.
- There is a moment with no stop between the cancel and the new order, as in 0017.
- A gap past the target fills at the open, at market, like the stop.
- **Checked in PAPER**: an order with only the target's condition is taken. **Not checked**: that it sells at the level, and whether IB would take a condition removed from a live order (the app no longer asks it to).
