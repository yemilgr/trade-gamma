# 05: Own orders at once

**What to build:** `AccountStream` listens to `openOrderEvent`, `orderStatusEvent` and `execDetailsEvent` for this client's orders and sends the account when they change, so that a placed, filled or cancelled order shows in the orders list, the chart's order lines and the positions as IB reports it. Today they wait for the 5 s poll plus the 1 s send limit (`SEND_EVERY_SECONDS`). The poll stays for other applications' orders, which IB keeps out of the events. Spec: [../spec.md](../spec.md), user stories 6, 7.

**Blocked by:** none

**Status:** ready-for-agent

- [ ] The three events rebuild the orders (and trades) the account lists from `ib.openTrades()` and the fills the library keeps, without a request to IB, and call `_changed()`
- [ ] The poll's result and the events' agree: an order is told by its permId or (client, order id), as `_each_once` does; no flicker between the two sources
- [ ] `SEND_EVERY_SECONDS` lowered for what an order changes (order rows, positions) to about 0.25 s; the trailing send keeps coalescing bursts (a Bracket's three statuses are one message)
- [ ] An order of another application keeps appearing and going through the poll
- [ ] The listeners are removed with the stream and re-added after a reconnection like the others
- [ ] pytest (`test_account.py`): a status event sends the account within the new limit; a burst of three is one message; the poll still adds an outside order
- [ ] vitest only if the page's model changes; docs: `docs/ARCHITECTURE.md` (account), CLAUDE.md if its summary of the kept state mentions the poll
