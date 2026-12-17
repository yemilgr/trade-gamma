# 17. A live order's OCA group is never revised: protective orders are born grouped

Date: 2026-12-03 · Status: accepted · Amends 0009 and 0010 in "regroup the take profit"

## Context

ADR 0009 (BE Trail) and ADR 0010 (protective orders from the chart) put a holding's stop and take profit in one OCA group by **regrouping** the live take profit: sending it again with its own `orderId` and a new `ocaGroup` / `ocaType`. Both listed that IB accepts this as a guess to check in PAPER. It doesn't. IB answers `10327 OCA group type revision is not allowed` (and `10326` for the group's name), also from no group into one. So a stop could not be added beside a loose take profit (or the other way round), and BE Stop / BE Trail failed whenever a take profit outside a group rested on the holding (spec 38).

## Decision

- **A group is never revised.** An order is created already inside its group, or cancelled and created again.
- **Born grouped.** Every stop, take profit or trailing stop the app creates on a holding (Stop / Take profit / Trail from the chart, BE Stop, BE Trail) is born in an OCA group of its own, `BE-<conId>-<ms>`, `ocaType` 1, even alone. The second order of the other kind joins that group with nothing to modify.
- **The partner is adopted.** A partner outside a group of ours (a Bracket leg whose parent filled, an order from before this ADR, another group of this client) is cancelled and sent again as a new order in the group: same type, prices, TIF and outside-RTH, the size left after any partial fill, no `parentId`. A trailing stop restarts at the more protective of its stop price and the last price less its distance.
- **One order of operations** (`Closer._swap`): work out the group; cancel what is replaced and the adopted partners at once and wait for IB; send the stop side first, then the take profit.
- **On failure.** If the stop side fails, what was sent is cancelled and what was cancelled is put back as it was, in its old group. If IB doesn't confirm cancelling what was sent, nothing is put back and the refusal says to check TWS. If the take profit fails after the stop side was sent, the stop side stays and the old take profit is **not** put back, because outside the new group it could fill beside the new stop.
- If an order being cancelled fills meanwhile, the holding has changed: nothing is sent and nothing is put back. Orders put back that had no group (a Bracket's legs, tied by a parent they no longer have) share one new group.
- Moving an order keeps its group and adopts nobody.
- The previews say what will be resent (`resends`), the LIVE confirmation lists it (`The take profit is resent`), and the success notice names it (`…; the take profit was resent in the same OCA group`).

## Considered options

- **Regrouping in place (0009 / 0010)**: IB refuses it.
- **Leaving a loose take profit outside the stop's group**: both could fill and leave an option short (0006).
- **Undoing everything when only the take profit fails**: it would be all or nothing, but it opens a second window without a stop, and if the old stop isn't accepted back the holding is left with none. Keeping the stop leaves the holding protected and only without a take profit.
- **Adopting loose orders on their own, without the user asking**: out of scope. A holding keeps its loose orders until an order of the other kind is added.

## Consequences

- The window of 0009 / 0010 in which the stop and the take profit were in different groups is gone. In its place, an adopted order is briefly absent: the take profit while a stop is added, and the stop while a take profit is added over a loose stop. The window of 0009 without a stop now also covers a take profit added over a loose stop.
- After a take profit fails, a holding can be left with a stop and no take profit. The refusal says so.
- Checked in PAPER by the user (2026-12-15), who reports that it works, with no detail per check; taken from that: IB accepts a new order in a group that has a live order, and in one whose others were cancelled; a `STP` and a `LMT` in one `ocaType` 1 group cancel each other; a copy of a Bracket leg without `parentId` is accepted.
- Still not known: whether a Bracket's legs already exclude each other without an `ocaGroup` (they are adopted either way). IB does update a `TRAIL`'s `trailStopPrice` as it trails (seen in PAPER, 2026-12-17), which `ib_conn.OrderWrapper` copies.
- The tests' `FakeIB` refuses any change of `ocaGroup` or `ocaType` of a live order with `10327`.
