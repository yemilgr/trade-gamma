# 01: Orders born grouped, the partner adopted

**What to build:** in `closing.py`, never revise the OCA group of a live order (IB: `10327`, and `10326` for the group name). Replace `_regroup` / `_ungroup` with one helper that follows the order of operations of the spec (compute the group, cancel what is replaced and wait, send stop-side first then take profit, restore on failure), used by `_create_stop`, `_swap` and `break_even_trail`.
- A loose stop, take profit or trail the app creates is always in its own `BE-<conId>-<ms>` group, `ocaType` 1, even alone.
- A partner not in a group of ours (Bracket leg with a filled parent, an older loose order, a foreign group of this client) is cancelled and resent as a new order (no `parentId`) in the group, next to the new one.
- `_move_orders` keeps the group of the copy and adopts nobody.

Make `FakeIB.placeOrder` refuse any change of `ocaGroup` or `ocaType` of a live order with `10327` (replace `rejects_oca_revision`, which is the old, narrower rule), and rewrite the tests that assert a regroup in place (`test_protect.py`, `test_break_even_stop.py`, `test_break_even_trail.py`).

**Blocked by:** none

**Status:** needs-triage

- [ ] A stop on a holding with an ungrouped take profit: the take profit is cancelled and resent in the new group, the stop is sent in it; no live order is revised
- [ ] The same with a take profit over an ungrouped stop or trail, and with Stop ↔ Trail swaps (old stop cancelled with the partner, both sent)
- [ ] Created alone, a stop, take profit or trail is in a `BE-` group with `ocaType` 1; a second one of the other kind joins it without cancelling anything
- [ ] BE Stop (create) and BE Trail with a Bracket take profit work and leave one group
- [ ] Moving a stop or take profit keeps its group and touches no partner
- [ ] The stop-side order is sent before the take profit
- [ ] A cancel IB does not confirm: what was cancelled is put back as it was, nothing sent, refusal says so
- [ ] A rejected new order: the sent ones are cancelled, the old ones restored in their old groups (a Bracket leg without `parentId`), the 409 says `put back` or `NO stop now`
- [ ] A holding with foreign orders, a changed holding, a concurrent action, the wrong side of the market: refused as before, nothing sent
- [ ] Never refused for risk
- [ ] pytest with the fake IB
