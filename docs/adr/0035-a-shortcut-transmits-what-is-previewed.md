# 35. Shift+T transmits what is previewed on the chart, in LIVE with no second press

Date: 2026-12-24 · Status: accepted · Amends 0022 in "LIVE on a second one" and 0027 in "LIVE two"

## Context

A pending Bracket or Open is sent only by a click on Transmit, which LIVE asks for twice, and discarded by its ✕ or Escape. The user wants a key for each.

## Decision

- **Shift+T** sends the pending Bracket or Open on one press, in PAPER and LIVE. The Transmit button keeps LIVE's two clicks.
- **Shift+C** discards it, as the ✕. It never touches an order already at IB, so it can't leave a holding without its stop.
- They act on the one pending thing, whichever chart it is on. With none, or with a text field, a dialog or a popup in use, they stay what they were: a capital letter, which opens the launcher.
- Shift+T sends nothing that isn't on screen (its chart loading, or behind a maximized one) nor what Transmit is off for: it says why. A held key, a leg being dragged and a send in flight are ignored.
- The backend path and its risk limits are unchanged.

## Considered options

- **Two presses in LIVE**, as the button: safer, but the user asked for one, as Ctrl+Shift+L / S have (0011).
- **Shift+C also cancelling live orders on the chart**: it would cancel the stops protecting a holding.

## Consequences

- A wrong Shift+T on LIVE with a preview on screen sends a real order; the backend limits are what stand in the way.
- A ticker starting with T or C can't be searched by typing its capital while something is pending; the lowercase letter still can.
