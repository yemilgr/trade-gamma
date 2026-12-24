# 22. A holding's Bracket is previewed on the chart and sent with Transmit

Date: 2026-12-10 · Status: accepted, amended by 0027 and 0035 · Amends 0015 in "a Bracket dialog"

## Context

ADR 0015 puts a Bracket on a holding from a dialog with a slider, a price and a percent for each leg. The prices are chosen away from the candles they are meant for. The user wants TradingView's gesture instead: see the legs on the chart, drag them, then send.

## Decision

- The Bracket dialog is removed. The holding's **Bracket** button and **Create Bracket** menu entry show a **pending Bracket** on its chart (opening it if needed), and the entry line gets **TP** and **SL** buttons to add one leg by a click or a drag. Nothing is sent to IB, not even untransmitted orders: it lives in the page.
- Only the legs the holding lacks are pending (a trailing stop counts as the stop). Live orders are still dragged as in 0007, sent on release.
- Prices are set by dragging only. A leg on the wrong side of the market blocks Transmit.
- **Transmit** sends: PAPER on one click, LIVE on a second one (0007).
- The backend is unchanged. Two legs go through the Bracket path (0015); one goes through the protective order path (0010), which pairs it with the existing order and its quantity (0020).

## Considered options

- **Keeping the dialog beside the chart preview**: typing an exact price stays possible, but two ways to do one thing.
- **Making drags of live orders wait for Transmit too**: one model for every line, but it undoes 0007 and leaves a moved stop unsent without the user noticing.
- **Sending the legs to TWS with `transmit=False`**: the preview would show in TWS, but it takes order ids and leaves orphan orders behind an abandoned preview.
- **Previewing an Open too (entry and both legs)**: TradingView does it, but sizing by Risk and Budget and the contract selection need their own design.

## Consequences

- No exact price can be typed.
- Two new legs can no longer replace a trailing stop by a stop; Alt+S does (0010).
- A pending Bracket is lost on reload or when its chart moves to another instrument, with nothing sent.
- Dragging is checked by hand in PAPER, as in 0007.
