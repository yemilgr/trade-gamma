# 18. Orders go ahead of the request queue: the connection's own client class

Date: 2026-12-06 · Status: accepted · Spec 52, ticket 02

## Context

`ib_async`'s client sends at most 45 messages a second, in order of arrival, with no priorities. A GEX batch (`reqMktData` + `cancelMktData` for up to 80 contracts) keeps that queue full for a couple of seconds, and a `placeOrder` or `cancelOrder` sent meanwhile waits behind it. The same library in a bare terminal, with nothing else queued, sends the order at once.

## Decision

- `IBConnection` builds its `IB` with `PriorityClient` (`ib_conn.py`, `make_ib()`), a subclass of `ib_async.Client`: the `ib_async` package is untouched. Its `sendMsg` puts `placeOrder` (`3`) and `cancelOrder` (`4`) messages in the queue after the order messages already waiting and ahead of every other message. They keep their order among themselves (a Bracket's parent first, the transmitting leg last) and everything else keeps first-come order.
- The 45 messages per 1 s window is IB's and is still respected: priority only reorders what is queued, so an order waits at most for the next free slot.
- A GEX batch sends its `reqMktData` in steps of `GEX_REQUEST_STEP` lines at no more than `GEX_REQUESTS_PER_SECOND` (30), so that slots stay free. Its cancels are not paced.
- The client logs when it starts and stops throttling (INFO) and remembers where each `placeOrder` message was in the queue and when it went out, for the order timing line (ticket 01).

## Consequences

- A `cancelOrder` also jumps ahead of the `reqMktData` of the same batch: harmless, they concern other requests.
- Tests that replace `IB` with `FakeIB` don't run this class; `tests/test_priority_client.py` drives it with a stubbed socket.
