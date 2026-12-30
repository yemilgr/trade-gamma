# 27. An Open of shares can be adjusted and sent on the chart

Date: 2026-12-16 · Status: accepted, amended by 0035, 0036 and 0039 · Amends 0022 in "Previewing an Open too"

## Context

ADR 0022 left the Open out of the chart: sizing by Risk and Budget and the contract selection needed their own design. The sizing now follows a typed stop live (spec 51), so shares can be done; choosing a contract still can't.

## Decision

- A setting, **Open shares from** (`order_ticket`), sends Open Long / Open Short of shares to the Open dialog (the default) or to the chart. Calls and puts keep the dialog; the Ctrl+Shift shortcuts keep sending without confirmation (0011).
- On the chart it is a **pending Open**, as the pending Bracket of 0022: it lives in the page, nothing reaches IB before **Transmit**, PAPER takes one click and LIVE two.
- There is one pending thing at a time: an Open or a Bracket, replaced by the next.
- The entry is the live price and isn't dragged. The stop loss and take profit start where the settings put them; only a leg the user dragged or added is sent as a price.
- The quantity is the backend's. The page works it out again while a leg is dragged or the price moves, and Transmit waits for the backend's preview of the legs. Since 2026-12-16 it can be typed beside Transmit (blank is the automatic one), and then it is sent as the dialog's is.

## Considered options

- **Replacing the dialog**: an exact price can only be typed there.
- **Dragging the entry too**, as a resting limit or stop order: another kind of order, left for later.

## Consequences

- No exact price can be typed on the chart.
- A pending Open is lost on reload or when its chart moves to another instrument or session, with nothing sent.
- Dragging and Transmit are checked by hand in PAPER.
