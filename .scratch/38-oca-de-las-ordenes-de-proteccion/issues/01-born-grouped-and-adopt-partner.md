# 01: Orders born grouped, the partner adopted

**What to build:** in `closing.py`, never revise the OCA group of a live order (IB: `10327`, and `10326` for the group name). Replace `_regroup` / `_ungroup` with one helper that follows the order of operations of the spec (compute the group, cancel what is replaced and wait, send stop-side first then take profit, restore on failure), used by `_create_stop`, `_swap` and `break_even_trail`.
- A loose stop, take profit or trail the app creates is always in its own `BE-<conId>-<ms>` group, `ocaType` 1, even alone.
- A partner not in a group of ours (Bracket leg with a filled parent, an older loose order, a foreign group of this client) is cancelled and resent as a new order (no `parentId`) in the group, next to the new one.
- `_move_orders` keeps the group of the copy and adopts nobody.

Make `FakeIB.placeOrder` refuse any change of `ocaGroup` or `ocaType` of a live order with `10327` (replace `rejects_oca_revision`, which is the old, narrower rule), and rewrite the tests that assert a regroup in place (`test_protect.py`, `test_break_even_stop.py`, `test_break_even_trail.py`).

**Blocked by:** none

**Status:** done

- [x] A stop on a holding with an ungrouped take profit: the take profit is cancelled and resent in the new group, the stop is sent in it; no live order is revised
- [x] The same with a take profit over an ungrouped stop or trail, and with Stop ↔ Trail swaps (old stop cancelled with the partner, both sent)
- [x] Created alone, a stop, take profit or trail is in a `BE-` group with `ocaType` 1; a second one of the other kind joins it without cancelling anything
- [x] BE Stop (create) and BE Trail with a Bracket take profit work and leave one group
- [x] Moving a stop or take profit keeps its group and touches no partner
- [x] The stop-side order is sent before the take profit
- [x] A cancel IB does not confirm: what was cancelled is put back as it was, nothing sent, refusal says so
- [x] A rejected new order: the sent ones are cancelled, the old ones restored in their old groups (a Bracket leg without `parentId`), the 409 says `put back` or `NO stop now`
- [x] A holding with foreign orders, a changed holding, a concurrent action, the wrong side of the market: refused as before, nothing sent
- [x] Never refused for risk
- [x] pytest with the fake IB

## Comments

Done (2026-12-03). Where it departs from the spec's order of operations, after the review:

- A take profit that fails after the stop side was sent keeps that stop side, and the old take profit is not put back: put back outside the new group it could fill beside the new stop (an option left short). The 409 says `the new stop stays in place; the holding has no take profit now`.
- If IB doesn't confirm cancelling the new orders after a failure, nothing is put back (two live stops in different groups could sell twice the holding); the 409 says to check TWS.
- An adopted order is resent for what is left of it after a partial fill, and an adopted `TRAIL` restarts at the more protective of its `trailStopPrice` and `last` ∓ its distance (whether IB updates `trailStopPrice` as it trails is to check in PAPER, ticket 03).
