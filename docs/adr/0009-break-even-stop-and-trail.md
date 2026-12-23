# 9. A holding's stop can be moved to break-even, or turned into a trailing stop

Date: 2026-11-10 · Status: accepted, amended by 0017 and 0034 · Amends 0007 in "quantity, side and type are never changed"

## Context

ADR 0007 let a live order's price be dragged and nothing else: no new type, no new orders outside an Open. The user now wants one click, from a holding, to protect the whole position at its average price (Break-Even Stop), or to replace the stop with a trailing stop that starts there (Break-Even Trail).

## Decision

- Both actions live on the Account drawer's holdings rows, next to Close and Close Half, and run through the backend path of `closing.py`. They are never refused for risk (they only reduce it), only while orders of other applications that this client can't manage rest on the holding, or while the holding already has a `TRAIL` of this client.
- The break-even is the holding's average price, with no commissions, snapped to the tick on the profit side. Both need the market at least one tick on the profit side; otherwise the button is disabled and the backend refuses.
- **Break-Even Stop**: the Bracket's stop legs are modified to the break-even (as 0007). With no stop leg, a GTC `STP` is created for the whole holding, in an OCA group with the take profit if there is one (else both could fill and leave an option short); if the legs cover less than the holding, the notice says so.
- **Break-Even Trail**: the take profit and the new `TRAIL` share an OCA group, so only one can close the holding (options are never sold short, 0006). Order: regroup the take profit (superseded by 0017: IB never revises a live order's group, so the take profit is cancelled and sent again in the new group); cancel the stop leg and wait for IB; send the `TRAIL`, GTC, trailing by `last − break-even`; if it fails, put the take profit and a `STP` back in the groups they had, at the cancelled leg's price, and show an IB rejection.
- Long and short shares, and long options; PAPER sends on click, LIVE asks first (0007).

## Considered options

- **Cancelling the whole Bracket and trailing alone**: simpler, but loses the take profit.
- **Keeping the take profit without an OCA group**: both could fill and leave an option short.
- **A configurable trail distance or break-even cushion**: more control, but a dialog where the user asked for one click.
- **Sending the `TRAIL` before cancelling the stop**: never unprotected, but the two could fill together.

## Consequences

- The app now changes an order's type and creates stops outside an Open.
- That IB accepts a changed `ocaGroup` on a live order was a guess, and it was wrong: IB refuses it (10327, spec 38), see 0017. That it accepts a `TRAIL` on options is confirmed (the user accepted it in PAPER, 2026-12-15, with no detail per check).
- Between cancelling the stop and the `TRAIL` being accepted the holding has no stop for a moment; the restore step covers a failure, not a crash.
- Between regrouping the take profit and IB confirming the stop's cancel, the stop and the take profit are in different OCA groups and could both fill. The order in the spec cannot close that window: cancelling the stop first would leave the holding without one. (0017 removes this window: nothing is regrouped.)
- BE Trail also sets `trailStopPrice` (the break-even, as the starting stop) and `ocaType` 1 on the take profit and the `TRAIL`; IB takes both (the user accepted it in PAPER, 2026-12-15, with no detail per check).
- LIVE asks a second confirm click (`Yes, BE Stop on LIVE`), as 0007.
- A trailing stop with a distance smaller than the cushion would stop out sooner, which is why the distance is not asked.
- If one of several stops is rejected while moving them to the break-even, the ones already moved are sent back to their old trigger.
- The trail distance is snapped to the coarser of the ticks at the break-even and at the last price.
