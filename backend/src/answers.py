"""How long IB has to answer the requests ib_async would wait on forever."""

import asyncio
import weakref
from collections.abc import Awaitable

# IB answers a request for contracts in a few seconds, and a snapshot of a
# price in up to 11; but it can leave one unanswered, neither ending it nor
# failing it (docs/SPEC.md §11.6, §11.16)
ANSWER_SECONDS = 30.0


class NoAnswer(ConnectionError):
    """IB didn't answer a request in time."""


async def answered[T](request: Awaitable[T], what: str) -> T:
    """What IB answers request with, or NoAnswer once ANSWER_SECONDS pass
    without it; what names the request in the error. An answer that comes
    later ib_async drops, like one from before a disconnection."""
    seconds = ANSWER_SECONDS
    try:
        return await asyncio.wait_for(request, seconds)
    except TimeoutError:
        raise NoAnswer(f"IB didn't answer {what} in {seconds:g} s") from None


_open_orders_locks: "weakref.WeakKeyDictionary" = weakref.WeakKeyDictionary()


async def all_open_orders(ib):
    """Every open order of every application, one request at a time.

    ib_async keeps one future for `reqAllOpenOrdersAsync` (the key
    "openOrders"): a second request while one waits replaces it, and the
    first is never answered. The account's poll and a Close both ask, so
    they take turns, and neither waits longer than ANSWER_SECONDS.

    Each order once: ib_async appends a trade to the answer every time IB
    sends its `openOrder` while the request waits, so one order (a Bracket's
    legs, say) can come back several times."""
    try:
        lock = _open_orders_locks[ib]
    except KeyError:
        lock = _open_orders_locks[ib] = asyncio.Lock()
    async with lock:
        trades = await answered(ib.reqAllOpenOrdersAsync(), "the open orders")
    return _each_once(trades)


def _each_once(trades):
    """The trades without repeats, in the order of their first sighting. An
    order is told by its permId (IB's, once it has one) or else by its client
    and order id. ib_async can keep two trades for one order, one under its
    permId (orderId 0) that no status update ever reaches and one under
    (client, orderId) that does: the second is the one kept, else the stale
    one would show an order long cancelled."""
    kept: dict = {}
    for trade in trades:
        order = trade.order
        key = order.permId or (order.clientId, order.orderId)
        if key not in kept or (not kept[key].order.orderId and order.orderId):
            kept[key] = trade
    return list(kept.values())
