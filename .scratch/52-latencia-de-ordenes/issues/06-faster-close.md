# 06: Faster Close

**What to build:** Close and Close Half wait less between their steps without dropping a guard. Today (`closing.py:_close`): `reqAllOpenOrders` (can queue behind the poll), cancel the legs, poll every 100 ms until IB confirms, then send the market order; Close Half also sleeps `SHRINK_SETTLE_SECONDS` (0.7 s). Spec: [../spec.md](../spec.md), user stories 8, 9.

**Blocked by:** 02, 04

**Status:** ready-for-agent

- [ ] `_wait_until` is event-driven (the trades' `statusEvent` / `cancelledEvent`) with the same timeout and the same refusal text, instead of sleeping 100 ms between checks
- [ ] The check for orders placed outside the app (`_refuse_if_outside_legs`) reads `ib.openTrades()` for this client's orders and asks IB (`reqAllOpenOrders`) only for the rest, and not behind the account poll's lock when that poll isn't mid-request
- [ ] Close Half's 0.7 s fixed sleep replaced by waiting for the shrunk legs' confirmation (the replacement's `Submitted`), with `SHRINK_SETTLE_SECONDS` kept as the longest it waits
- [ ] Unchanged: one Close per holding at a time, the holding as confirmed, whole shares or contracts only, cancel-before-send (a stop left behind would reverse the position), the Close Half watch and resend
- [ ] pytest (`test_closing.py`, `test_close_half.py`): the order is sent right after the confirmation (fake clock: no 100 ms steps); every existing refusal still raised
- [ ] Docs: `docs/ARCHITECTURE.md` (closing)
