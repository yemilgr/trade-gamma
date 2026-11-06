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
    they take turns, and neither waits longer than ANSWER_SECONDS."""
    try:
        lock = _open_orders_locks[ib]
    except KeyError:
        lock = _open_orders_locks[ib] = asyncio.Lock()
    async with lock:
        return await answered(ib.reqAllOpenOrdersAsync(), "the open orders")
