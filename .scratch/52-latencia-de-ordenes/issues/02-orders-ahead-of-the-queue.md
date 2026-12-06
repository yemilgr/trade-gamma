# 02: Orders ahead of the queue

**What to build:** `placeOrder` and `cancelOrder` jump the `ib_async` client's request queue, and the GEX's batches leave room in the budget. Today the client sends 45 messages a second in arrival order; a batch of 50 option lines (`chain.py:_batch`: 50 `reqMktData`, 50 `cancelMktData`, 2 `reqMarketDataType`) keeps the queue full for about two seconds and an order sent meanwhile waits behind it. Spec: [../spec.md](../spec.md), user stories 1, 2.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] The order messages go to the front of the client's queue (`appendleft`), still counted by the 45/s window; every other message keeps its order
- [ ] Done in one place the connection owns (a `Client` subclass or a narrow wrapper in `ib_conn.py`), not scattered through callers; `ib_async` itself untouched
- [ ] The GEX batches pace themselves under the limit (a share of it, a constant next to `GEX_BATCH_SIZE`'s use) so that a slot is nearly always free for an order; the batch's result is unchanged
- [ ] With a full queue, an order is sent in the next free slot, before the lines queued earlier (test with the fake client: 200 queued data requests, then a `placeOrder`)
- [ ] A Bracket's three messages stay in order among themselves (parent first, `transmit` on the last)
- [ ] Never more than 45 messages in any 1 s window
- [ ] A short ADR if the connection's client class changes
- [ ] pytest (`test_ib_conn.py`, `test_chain.py`); docs: `docs/ARCHITECTURE.md`, CLAUDE.md's gotchas (the queue)
