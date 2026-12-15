# 15. A Bracket can be put on a holding that is already open

Date: 2026-11-18 · Status: accepted, amended by 0022 · Amends 0010 in "one order at a time"

## Context

A Bracket was only born with an Open (0006). ADR 0010 let a stop or a take profit be placed on a holding, one at a time, by a shortcut and a click on the chart. The user now wants both legs at once from the holdings panel, set with a slider that shows each leg's price and its percent from the entry.

## Decision

- A **Bracket dialog** (`BracketDialog`) opens from a **Bracket** button on a holding's row, and from **Create Bracket** in the menu a right click on the row opens (Close, Close Half, BE Stop, BE Trail and Create Bracket; the ones that can't be done are disabled with the reason).
- Each leg has an on/off switch (at least one on), a slider, a price and a percent from the holding's average price, signed as the price moved, and what the holding wins or loses there. The slider spans from a tick on its side of the market (what 0010 accepts) to 25% (shares) or 95% (options) of loss for the stop, and 100% or 300% of gain for the take profit; typing a price or percent goes past it, and the dialog shows the backend's rule.
- Always the whole holding. A holding that already has a stop, a take profit or a trailing stop opens the dialog at their prices, and Confirm moves them (a trailing stop is replaced by the stop), as 0009 and 0010.
- `POST /api/bracket/{con_id}` (`Closer.bracket`) checks both prices against the market before sending anything, then sends the stop and the take profit **born in one new OCA group** (stop first): IB never revises the group of a live order (10327, spec 38), so nothing is regrouped. Orders the holding has outside a group of ours (a loose stop from before, a Bracket leg) are cancelled and sent again in it, which needs both legs on; a holding whose orders are all in one `BE-` group has them moved, as `protect` does. If the take profit is refused after the stop was accepted, the stop stays and the error says so.
- PAPER sends on Confirm, LIVE asks a second click (0007). Never refused for risk. The distances of the last Bracket, in percent, are kept (`bracket` key of the kept state, 0013) apart for shares and options, and a new one starts there (5% / 10% and 30% / 50% at first).

## Considered options

- **Undoing the stop when the take profit fails**: all or nothing, but it adds a second window without a stop. The holding stays protected instead.
- **A quantity field**: partial brackets, but it leaves part of the holding without protection (as 0010 decided).
- **One slider with both legs**: fewer controls, but the two legs are independent and either can be left off.

## Consequences

- The Daily Loss Limit and the Budget don't apply, as in 0010.
- The guesses of 0009 and 0010 are settled: IB refuses regrouping a live order (0017) and accepts a `TRAIL` on options (PAPER, 2026-12-15).
- A stop above the average price but under the market (locking profit) is allowed, so the slider's percent can be positive for a long's stop.
