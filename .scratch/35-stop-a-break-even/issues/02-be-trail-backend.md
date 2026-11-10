# 02: BE Trail in the backend

**What to build:** `POST /api/break-even-trail/{con_id}`, same path and refusals as ticket 01. Order: resend the take profit with a new `ocaGroup` (refuse everything if IB rejects it); cancel the stop legs and wait for IB; send a GTC `TRAIL` for the whole holding with the same `ocaGroup` and distance `last − break-even` (tick-snapped, so its stop starts at the break-even); if it fails, put a `STP` back at the cancelled leg's price and surface the failure as an IB rejection (`rejections.py`). With no take profit the `TRAIL` goes alone; with no stop leg, the first two steps are skipped. Refused when the cushion is under a tick. Preview as in 01 with the trail distance.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] Take profit and `TRAIL` share an `ocaGroup`; the cancelled stop and the `TRAIL` are never both live
- [ ] A rejected `ocaGroup` change leaves everything as it was
- [ ] A failed `TRAIL` restores the `STP` and reaches the page as an `order_rejected` message
- [ ] No take profit: the `TRAIL` goes alone; no stop leg: it just covers the holding
- [ ] Cushion under a tick: refused with its reason, nothing sent
- [ ] Options are never left short in any path (a test per failure step)
- [ ] pytest with the fake IB
