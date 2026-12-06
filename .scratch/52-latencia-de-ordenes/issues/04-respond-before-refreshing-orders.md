# 04: Respond before refreshing orders

**What to build:** the endpoints that end in `await account.refresh_orders()` (`api.py`: BE Stop, BE Trail, protect, bracket, cancel, change price) answer as soon as IB has confirmed the order, and refresh the account's orders in the background. Today the response waits for two more IB round trips (`reqAllOpenOrders`, `reqExecutions`), and the first can queue behind the 5 s poll's lock. Spec: [../spec.md](../spec.md), user story 5.

**Blocked by:** none

**Status:** ready-for-agent

- [ ] The refresh is a task kept by the app (no orphan task that disappears at shutdown, no unhandled exception: it logs and ends), one at a time; a second request while one runs is folded into it
- [ ] Still runs when the operation fails or IB is slow to confirm (the order may be gone by now), as the `finally` does today
- [ ] The response's body and status codes are unchanged
- [ ] Shutdown cancels a refresh in flight cleanly (`timeout_graceful_shutdown`)
- [ ] pytest (`test_api.py`): the response doesn't wait for a slow `reqAllOpenOrders`; the refresh still happens; an error in it doesn't reach the client
- [ ] Docs: `docs/ARCHITECTURE.md` (api)
